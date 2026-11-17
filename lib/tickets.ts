import { randomUUID } from "crypto";
import type { PoolClient } from "pg";
import { dbQuery, withTransaction } from "@/lib/db";
import { decideCheckIn, payloadStateFor, type QrVerification } from "@/lib/checkin";
import { decodePayload, generateQrSecret, QR_MAX_AGE_MS, signQrPayload, verifyQrPayload } from "@/lib/qr";

export type TicketStatus = "issued" | "revoked" | "checked_in";

export interface TicketRecord {
  id: string;
  student_name: string;
  student_number: string;
  status: TicketStatus;
  qr_secret: string;
  issued_by: string | null;
  issued_at: Date;
  updated_at: Date;
  checked_in_at: Date | null;
  checked_in_gate: string | null;
  checked_in_verifier: string | null;
  ticket_code: number | null;
}

export interface PublicTicket {
  id: string;
  studentName: string;
  studentNumber: string;
  status: TicketStatus;
  ticketCode: string | null;
  issuedBy: string | null;
  issuedAt: string;
  updatedAt: string;
  checkedInAt: string | null;
  checkedInGate: string | null;
  checkedInVerifier: string | null;
}

export interface TicketWithQrPayload {
  ticket: PublicTicket;
  qrPayload: string;
  qrExpiresAt: string;
}

export function mapTicket(record: TicketRecord): PublicTicket {
  return {
    id: record.id,
    studentName: record.student_name,
    studentNumber: record.student_number,
    status: record.status,
    ticketCode: record.ticket_code ? record.ticket_code.toString() : null,
    issuedBy: record.issued_by,
    issuedAt: record.issued_at.toISOString(),
    updatedAt: record.updated_at.toISOString(),
    checkedInAt: record.checked_in_at ? record.checked_in_at.toISOString() : null,
    checkedInGate: record.checked_in_gate,
    checkedInVerifier: record.checked_in_verifier,
  };
}

export interface IssueTicketInput {
  studentName: string;
  studentNumber: string;
  issuedBy?: string | null;
}

async function allocateTicketCode(client: PoolClient) {
  // 回收池与序列同时被占满时，原写法会无限循环；限制次数后明确报错
  const MAX_ATTEMPTS = 1000;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const recycled = await claimRecycledTicketCode(client);
    if (recycled !== null && (await isTicketCodeAvailable(client, recycled))) {
      return recycled;
    }

    if (recycled !== null) {
      continue;
    }

    const nextValue = await getNextSequenceTicketCode(client);
    if (await isTicketCodeAvailable(client, nextValue)) {
      return nextValue;
    }
  }

  throw new Error("门票编号分配失败：回收池与序列均无法提供可用编号，请检查 ticket_code_pool 与 ticket_code_seq");
}

async function getNextSequenceTicketCode(client: PoolClient) {
  try {
    const result = await client.query<{ ticket_code: string }>(
      "SELECT nextval('ticket_code_seq')::bigint AS ticket_code"
    );
    const value = result.rows[0]?.ticket_code;
    if (!value) {
      throw new Error("门票编号已分配完毕");
    }
    return Number(value);
  } catch (error) {
    if ((error as Error).message.includes("reached MAXVALUE")) {
      throw new Error("门票编号已用尽，请联系管理员扩容");
    }
    throw error;
  }
}

async function isTicketCodeAvailable(client: PoolClient, code: number) {
  const result = await client.query(`SELECT 1 FROM tickets WHERE ticket_code = $1 LIMIT 1`, [code]);
  return result.rowCount === 0;
}

async function claimRecycledTicketCode(client: PoolClient) {
  const result = await client.query<{ code: number }>(
    `
      WITH candidate AS (
        SELECT code FROM ticket_code_pool ORDER BY code LIMIT 1
      )
      DELETE FROM ticket_code_pool
      WHERE code IN (SELECT code FROM candidate)
      RETURNING code
    `
  );
  return result.rows[0]?.code ?? null;
}

function buildTicketResponse(record: TicketRecord): TicketWithQrPayload {
  return {
    ticket: mapTicket(record),
    qrPayload: signQrPayload(record.id, record.qr_secret),
    qrExpiresAt: new Date(Date.now() + QR_MAX_AGE_MS).toISOString(),
  };
}

export async function issueTicket(input: IssueTicketInput, client?: PoolClient): Promise<TicketWithQrPayload> {
  // 允许调用方把发放纳入自己更大的事务（例如领票时要与名单回写保持原子）
  if (client) {
    return issueTicketWithClient(client, input);
  }
  return withTransaction((tx) => issueTicketWithClient(tx, input));
}

async function issueTicketWithClient(client: PoolClient, input: IssueTicketInput): Promise<TicketWithQrPayload> {
  const normalizedName = input.studentName.trim();
  const normalizedNumber = input.studentNumber.trim();
  const issuedBy = input.issuedBy?.trim() || null;

  const existing = await client.query<TicketRecord>(
    `SELECT * FROM tickets WHERE student_number = $1 LIMIT 1`,
    [normalizedNumber]
  );

  const existingRecord = existing.rows[0];
  if (existingRecord) {
    const newSecret = generateQrSecret();
    const updated = await client.query<TicketRecord>(
      `
        UPDATE tickets
        SET student_name = $1,
            issued_by = $2,
            status = 'issued',
            qr_secret = $3,
            updated_at = NOW(),
            checked_in_at = NULL,
          checked_in_gate = NULL,
          checked_in_verifier = NULL
        WHERE student_number = $4
        RETURNING *
      `,
      [normalizedName, issuedBy, newSecret, normalizedNumber]
    );
    return buildTicketResponse(updated.rows[0]);
  }

  const qrSecret = generateQrSecret();
  const ticketCode = await allocateTicketCode(client);

  // 用 SAVEPOINT 隔离唯一冲突：事务一旦报错整体中止，必须先回滚到保存点才能继续查询
  await client.query("SAVEPOINT issue_ticket");
  try {
    const inserted = await client.query<TicketRecord>(
      `
        INSERT INTO tickets (id, student_name, student_number, status, qr_secret, issued_by, ticket_code)
        VALUES ($1, $2, $3, 'issued', $4, $5, $6)
        RETURNING *
      `,
      [randomUUID(), normalizedName, normalizedNumber, qrSecret, issuedBy, ticketCode]
    );
    await client.query("RELEASE SAVEPOINT issue_ticket");
    return buildTicketResponse(inserted.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT issue_ticket");

    const conflict = error as { code?: string; constraint?: string };
    // 只处理「学号被抢先插入」这一种冲突。tickets 上 student_number 与 ticket_code
    // 都是 UNIQUE，若只判 SQLSTATE 会把票号冲突也当成幂等命中，掩盖真实错误。
    if (conflict.code === "23505" && conflict.constraint === "tickets_student_number_key") {
      // 该号并未真正写入任何行，退回回收池，避免序列出现永久空洞
      await client.query(`INSERT INTO ticket_code_pool (code) VALUES ($1) ON CONFLICT DO NOTHING`, [ticketCode]);

      const raced = await client.query<TicketRecord>(
        `SELECT * FROM tickets WHERE student_number = $1 LIMIT 1`,
        [normalizedNumber]
      );
      const record = raced.rows[0];
      if (record) {
        return buildTicketResponse(record);
      }
    }
    throw error;
  }
}

export async function deleteTicket(ticketId: string) {
  return withTransaction(async (client) => {
    await client.query(`DELETE FROM lottery_results WHERE ticket_id = $1`, [ticketId]);
    await client.query(`DELETE FROM checkins WHERE ticket_id = $1`, [ticketId]);
    await client.query(`DELETE FROM ticket_claimants WHERE claimed_ticket_id = $1`, [ticketId]);
    const result = await client.query<TicketRecord>(`DELETE FROM tickets WHERE id = $1 RETURNING *`, [ticketId]);
    const record = result.rows[0];
    return record ? mapTicket(record) : null;
  });
}

export async function getTicketByStudent(
  studentName: string,
  studentNumber: string,
  client?: PoolClient
): Promise<TicketWithQrPayload | null> {
  const sql = `
    SELECT * FROM tickets
    WHERE LOWER(student_name) = LOWER($1)
      AND student_number = $2
      AND status <> 'revoked'
    LIMIT 1
  `;
  const params = [studentName.trim(), studentNumber.trim()];
  const result = client
    ? await client.query<TicketRecord>(sql, params)
    : await dbQuery<TicketRecord>(sql, params);

  const record = result.rows[0];
  if (!record) {
    return null;
  }

  return buildTicketResponse(record);
}

export async function getTicketById(ticketId: string) {
  const result = await dbQuery<TicketRecord>(`SELECT * FROM tickets WHERE id = $1 LIMIT 1`, [ticketId]);
  return result.rows[0] ?? null;
}

export interface CheckInResult {
  ticket?: PublicTicket | null;
  success: boolean;
  reason?: string;
}

export async function checkInTicket(
  encodedPayload: string,
  gate: string,
  verifier: string,
  scannedPayloadRaw?: string
): Promise<CheckInResult> {
  const gateValue = gate || null;
  const verifierValue = verifier || null;
  const auditPayload = scannedPayloadRaw ?? encodedPayload;

  let ticketId: string | null = null;
  try {
    ticketId = decodePayload(encodedPayload).ticketId;
  } catch {
    ticketId = null;
  }

  const ticket = ticketId ? await getTicketById(ticketId) : undefined;

  let verification: QrVerification | null = null;
  if (ticket) {
    try {
      const result = verifyQrPayload(encodedPayload, ticket.qr_secret);
      verification = { isValid: result.isValid, isFresh: result.isFresh };
    } catch {
      verification = null;
    }
  }

  const payloadState = payloadStateFor(ticketId !== null, verification);

  const decision = decideCheckIn(
    ticket ? { status: ticket.status, checkedInAt: ticket.checked_in_at } : null,
    payloadState
  );

  if (!decision.success || !ticket) {
    await logFailedScan(ticket?.id ?? null, auditPayload, gateValue, verifierValue, decision.outcome);
    return {
      success: false,
      reason: decision.reason,
      ticket: ticket ? mapTicket(ticket) : null,
    };
  }

  const now = new Date();
  const updated = await withTransaction(async (client) => {
    // 条件更新保证同一张票在并发下只会成功核验一次
    const result = await client.query<TicketRecord>(
      `
        UPDATE tickets
        SET status = 'checked_in',
            checked_in_at = $2,
            checked_in_gate = $3,
            checked_in_verifier = $4,
            updated_at = $2
        WHERE id = $1
          AND checked_in_at IS NULL
          AND status <> 'revoked'
        RETURNING *
      `,
      [ticket.id, now, gateValue, verifierValue]
    );

    const record = result.rows[0];
    if (!record) return null;

    await client.query(
      `INSERT INTO checkins (id, ticket_id, gate, verifier, scanned_payload, result) VALUES ($1, $2, $3, $4, $5, $6)`,
      [randomUUID(), ticket.id, gateValue, verifierValue, auditPayload, "success"]
    );

    return record;
  });

  if (!updated) {
    // 条件更新没命中：说明这张票在本次核验期间已被其他闸口核验、撤销或删除
    const latest = await getTicketById(ticket.id);
    if (!latest) {
      await logFailedScan(ticket.id, auditPayload, gateValue, verifierValue, "not_found");
      return { success: false, reason: "未找到门票", ticket: null };
    }
    const wasCheckedIn = Boolean(latest.checked_in_at);
    const auditReason = wasCheckedIn ? "already_checked_in" : "revoked";
    await logFailedScan(ticket.id, auditPayload, gateValue, verifierValue, auditReason);
    return {
      success: false,
      reason: wasCheckedIn ? "门票已核验" : "门票已被撤销",
      ticket: mapTicket(latest),
    };
  }

  return { success: true, ticket: mapTicket(updated) };
}

export async function logFailedScan(ticketId: string | null, encodedPayload: string, gate: string | null, verifier: string | null, reason: string) {
  try {
    await dbQuery(
      `INSERT INTO checkins (id, ticket_id, gate, verifier, scanned_payload, result) VALUES ($1, $2, $3, $4, $5, $6)`,
      [randomUUID(), ticketId, gate, verifier, encodedPayload, reason]
    );
  } catch (error) {
    // 审计写入失败不应把一次失败的核验变成 500，否则前端连原因都拿不到
    console.error("failed to persist failed-scan log", error);
  }
}

export interface TicketFilterOptions {
  search?: string;
  limit?: number;
  page?: number;
}
export interface TicketListResult {
  tickets: PublicTicket[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TicketStats {
  total: number;
  issued: number;
  checkedIn: number;
  notCheckedIn: number;
  revoked: number;
}

export async function listTickets(options: TicketFilterOptions = {}): Promise<TicketListResult> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const requestedPage = Math.max(options.page ?? 1, 1);
  const search = options.search?.trim();
  const searchTerm = search ? `%${search}%` : null;

  const countResult = await dbQuery<{ count: string }>(
    `
    SELECT COUNT(*)
    FROM tickets
    WHERE ($1::text IS NULL OR student_number ILIKE $1 OR student_name ILIKE $1)
  `,
    [searchTerm]
  );

  const total = Number(countResult.rows[0]?.count ?? 0);
  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);
  const safePage = Math.min(requestedPage, totalPages);
  const offset = total === 0 ? 0 : (safePage - 1) * limit;

  const records = await dbQuery<TicketRecord>(
    `
    SELECT * FROM tickets
    WHERE ($1::text IS NULL OR student_number ILIKE $1 OR student_name ILIKE $1)
    ORDER BY issued_at DESC, id ASC
    LIMIT $2 OFFSET $3
  `,
    [searchTerm, limit, offset]
  );

  return {
    tickets: records.rows.map(mapTicket),
    total,
    page: total === 0 ? 1 : safePage,
    pageSize: limit,
  };
}

export async function getTicketsByIds(ticketIds: string[]): Promise<PublicTicket[]> {
  if (!ticketIds.length) {
    return [];
  }
  const result = await dbQuery<TicketRecord>(
    `SELECT * FROM tickets WHERE id = ANY($1::uuid[])`,
    [ticketIds]
  );
  const mapped = result.rows.map(mapTicket);
  const mappedById = new Map(mapped.map((ticket) => [ticket.id, ticket]));
  return ticketIds.map((id) => mappedById.get(id)).filter((ticket): ticket is PublicTicket => Boolean(ticket));
}

export async function getAllTickets(search?: string | null): Promise<PublicTicket[]> {
  const normalized = search?.trim();
  const searchTerm = normalized ? `%${normalized}%` : null;
  const result = await dbQuery<TicketRecord>(
    `
    SELECT * FROM tickets
    WHERE ($1::text IS NULL OR student_number ILIKE $1 OR student_name ILIKE $1)
    ORDER BY issued_at DESC, id ASC
  `,
    [searchTerm]
  );
  return result.rows.map(mapTicket);
}

export async function getTicketStats(): Promise<TicketStats> {
  const result = await dbQuery<{ total: string; issued: string; checked_in: string; revoked: string }>(
    `
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE status <> 'revoked') AS issued,
        COUNT(*) FILTER (WHERE status = 'checked_in') AS checked_in,
        COUNT(*) FILTER (WHERE status = 'revoked') AS revoked
      FROM tickets
    `
  );

  const row = result.rows[0] ?? { total: "0", issued: "0", checked_in: "0", revoked: "0" };
  const issued = Number(row.issued ?? 0);
  const checkedIn = Number(row.checked_in ?? 0);
  const revoked = Number(row.revoked ?? 0);
  const total = Number(row.total ?? 0);
  const notCheckedIn = Math.max(issued - checkedIn, 0);
  return { total, issued, checkedIn, notCheckedIn, revoked };
}
