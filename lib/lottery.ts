import { randomUUID } from "crypto";
import { dbQuery, withTransaction } from "@/lib/db";
import { mapTicket, PublicTicket, TicketRecord } from "@/lib/tickets";

export type LotteryCandidate = PublicTicket;

export interface LotteryResultRecord {
  id: string;
  prizeLabel: string | null;
  operator: string | null;
  createdAt: string;
  ticket: PublicTicket;
}

export async function getLotteryCandidates() {
  const result = await dbQuery<TicketRecord>(
    `
      SELECT t.*
      FROM tickets t
      WHERE t.status = 'checked_in'
      ORDER BY t.checked_in_at DESC NULLS LAST, t.updated_at DESC
    `
  );
  return result.rows.map(mapTicket);
}

export async function recordLotteryWinner(options: { ticketId: string; prizeLabel?: string | null; operator?: string | null }) {
  const { ticketId, prizeLabel, operator } = options;
  return withTransaction(async (client) => {
    const ticketResult = await client.query<TicketRecord>(
      `SELECT * FROM tickets WHERE id = $1 AND status = 'checked_in' LIMIT 1`,
      [ticketId]
    );
    const ticket = ticketResult.rows[0];
    if (!ticket) {
      const error = new Error("该门票尚未完成入场，无法参与抽奖");
      (error as Error & { status?: number }).status = 400;
      throw error;
    }

    const inserted = await client.query(
      `
        INSERT INTO lottery_results (id, ticket_id, prize_label, operator)
        VALUES ($1, $2, $3, $4)
        RETURNING id, prize_label, operator, created_at
      `,
      [randomUUID(), ticketId, prizeLabel ?? null, operator ?? null]
    );

    return {
      id: inserted.rows[0].id as string,
      prizeLabel: inserted.rows[0].prize_label as string | null,
      operator: inserted.rows[0].operator as string | null,
      createdAt: (inserted.rows[0].created_at as Date).toISOString(),
      ticket: mapTicket(ticket),
    } satisfies LotteryResultRecord;
  });
}

interface LotteryResultRow extends TicketRecord {
  lottery_id: string;
  prize_label: string | null;
  operator: string | null;
  created_at: Date;
}

export async function listLotteryResults(limit = 30) {
  const result = await dbQuery<LotteryResultRow>(
    `
      SELECT lr.id AS lottery_id,
             lr.prize_label,
             lr.operator,
             lr.created_at,
             t.*
      FROM lottery_results lr
      JOIN tickets t ON t.id = lr.ticket_id
      ORDER BY lr.created_at DESC
      LIMIT $1
    `,
    [limit]
  );

  return result.rows.map((row) => ({
    id: row.lottery_id,
    prizeLabel: row.prize_label,
    operator: row.operator,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
    ticket: mapTicket(row),
  }));
}
