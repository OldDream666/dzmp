import { randomUUID } from "crypto";
import { dbQuery, withTransaction } from "@/lib/db";
import { getTicketByStudent, issueTicket, TicketWithQrPayload } from "@/lib/tickets";

interface ClaimantRecord {
  id: string;
  student_name: string;
  student_number: string;
  origin: string | null;
  metadata: Record<string, unknown> | null;
  imported_at: string;
  claimed_ticket_id: string | null;
  claimed_at: string | null;
}

export interface ClaimTicketResult {
  payload: TicketWithQrPayload;
  alreadyClaimed: boolean;
}

export interface ClaimantEntry {
  id: string;
  studentName: string;
  studentNumber: string;
  origin: string | null;
  metadata: Record<string, unknown> | null;
  importedAt: string;
  claimedTicketId: string | null;
  claimedAt: string | null;
}

export type ClaimantFilter = "all" | "claimed" | "unclaimed";

export interface ClaimantListOptions {
  search?: string;
  page?: number;
  limit?: number;
  claimed?: ClaimantFilter;
}

export interface ClaimantListResult {
  claimants: ClaimantEntry[];
  total: number;
  page: number;
  pageSize: number;
  stats: {
    total: number;
    claimed: number;
    unclaimed: number;
  };
}

export class ClaimError extends Error {
  constructor(message: string, public code: "not_found" | "name_mismatch" | "already_claimed" | "revoked") {
    super(message);
    this.name = "ClaimError";
  }
}

function normalize(value: string) {
  return value.trim();
}

function isSameName(expected: string, actual: string) {
  return expected.localeCompare(actual, "zh-CN", { sensitivity: "base" }) === 0;
}

function mapClaimant(record: ClaimantRecord): ClaimantEntry {
  return {
    id: record.id,
    studentName: record.student_name,
    studentNumber: record.student_number,
    origin: record.origin,
    metadata: record.metadata,
    importedAt: record.imported_at,
    claimedTicketId: record.claimed_ticket_id,
    claimedAt: record.claimed_at,
  };
}

export async function claimTicketForStudent(studentName: string, studentNumber: string): Promise<ClaimTicketResult> {
  const normalizedNumber = normalize(studentNumber);
  const normalizedName = normalize(studentName);

  return withTransaction(async (client) => {
    // 锁住该学生的名单行：同一学号的并发领取（重复点击、超时重试）在这里串行化，
    // 后到的请求会看到 claimed_ticket_id 已有值，返回「已领取」而不是报唯一冲突
    const result = await client.query<ClaimantRecord>(
      `SELECT * FROM ticket_claimants WHERE student_number = $1 LIMIT 1 FOR UPDATE`,
      [normalizedNumber]
    );

    const record = result.rows[0];
    if (!record) {
      throw new ClaimError("暂未进入领票名单，请联系活动负责人", "not_found");
    }

    if (!isSameName(record.student_name.trim(), normalizedName)) {
      throw new ClaimError("姓名与报名信息不匹配，请确认输入", "name_mismatch");
    }

    if (record.claimed_ticket_id) {
      const existing = await getTicketByStudent(record.student_name, record.student_number, client);
      if (existing) {
        return { payload: existing, alreadyClaimed: true };
      }
    }

    // 被管理员撤销的票不能被自助领票「复活」：issueTicket 的查询不过滤状态，
    // 命中已撤销的行会把它改回 issued 并换新密钥，等于让撤销失效
    const revoked = await client.query(
      `SELECT 1 FROM tickets WHERE student_number = $1 AND status = 'revoked' LIMIT 1`,
      [record.student_number]
    );
    if (revoked.rowCount) {
      throw new ClaimError("该门票已被撤销，请联系活动负责人", "revoked");
    }

    const issued = await issueTicket(
      {
        studentName: record.student_name,
        studentNumber: record.student_number,
        issuedBy: record.origin ?? "自助领票",
      },
      client
    );

    await client.query(
      `UPDATE ticket_claimants SET claimed_ticket_id = $1, claimed_at = NOW() WHERE id = $2`,
      [issued.ticket.id, record.id]
    );

    return { payload: issued, alreadyClaimed: false };
  });
}

export async function upsertClaimant(entry: { studentName: string; studentNumber: string; origin?: string | null; metadata?: Record<string, unknown> | null }) {
  await dbQuery(
    `
      INSERT INTO ticket_claimants (id, student_name, student_number, origin, metadata)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (student_number) DO UPDATE
        SET student_name = EXCLUDED.student_name,
            origin = COALESCE(EXCLUDED.origin, ticket_claimants.origin),
            metadata = COALESCE(EXCLUDED.metadata, ticket_claimants.metadata),
            imported_at = NOW()
    `,
    [randomUUID(), entry.studentName.trim(), entry.studentNumber.trim(), entry.origin ?? null, entry.metadata ?? null]
  );
}

export async function listClaimants(options: ClaimantListOptions = {}): Promise<ClaimantListResult> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const requestedPage = Math.max(options.page ?? 1, 1);
  const search = options.search?.trim();
  const searchTerm = search ? `%${search}%` : null;
  const claimedFilter = options.claimed ?? "all";

  const filters: string[] = [];
  const params: unknown[] = [];

  if (searchTerm) {
    params.push(searchTerm);
    filters.push(`(student_number ILIKE $${params.length} OR student_name ILIKE $${params.length})`);
  }

  if (claimedFilter === "claimed") {
    filters.push("claimed_ticket_id IS NOT NULL");
  } else if (claimedFilter === "unclaimed") {
    filters.push("claimed_ticket_id IS NULL");
  }

  const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const countResult = await dbQuery<{ count: string }>(`SELECT COUNT(*) FROM ticket_claimants ${whereClause}`, params);
  const total = Number(countResult.rows[0]?.count ?? 0);
  const totalPages = total === 0 ? 1 : Math.ceil(total / limit);
  const safePage = Math.min(requestedPage, totalPages);
  const offset = total === 0 ? 0 : (safePage - 1) * limit;

  const statsResult = await dbQuery<{ total: string; claimed: string }>(
    `
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE claimed_ticket_id IS NOT NULL) AS claimed
      FROM ticket_claimants
      ${searchTerm ? `WHERE (student_number ILIKE $1 OR student_name ILIKE $1)` : ""}
    `,
    searchTerm ? [searchTerm] : []
  );

  const statsRow = statsResult.rows[0] ?? { total: "0", claimed: "0" };
  const claimed = Number(statsRow.claimed ?? 0);
  const stats = {
    total: Number(statsRow.total ?? 0),
    claimed,
    unclaimed: Math.max(Number(statsRow.total ?? 0) - claimed, 0),
  };

  const queryParams = [...params, limit, offset];
  const records = await dbQuery<ClaimantRecord>(
    `
      SELECT * FROM ticket_claimants
      ${whereClause}
      ORDER BY imported_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `,
    queryParams
  );

  return {
    claimants: records.rows.map(mapClaimant),
    total,
    page: total === 0 ? 1 : safePage,
    pageSize: limit,
    stats,
  };
}

export async function removeClaimants(ids: string[]): Promise<number> {
  if (!ids.length) {
    return 0;
  }
  const result = await dbQuery(`DELETE FROM ticket_claimants WHERE id = ANY($1::uuid[])`, [ids]);
  return result.rowCount ?? 0;
}
