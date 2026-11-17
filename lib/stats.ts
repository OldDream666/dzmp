import type { PublicTicket } from "@/lib/tickets";

export interface TicketStats {
  total: number;
  issued: number;
  checkedIn: number;
  notCheckedIn: number;
  revoked: number;
}

/**
 * 与 /api/admin/tickets/stats 口径保持一致：
 * issued 表示「非撤销总数」，notCheckedIn 为其中尚未核验的部分。
 */
export function summarizeTickets(tickets: PublicTicket[]): TicketStats {
  let checkedIn = 0;
  let revoked = 0;

  for (const ticket of tickets) {
    if (ticket.status === "checked_in") checkedIn += 1;
    else if (ticket.status === "revoked") revoked += 1;
  }

  const total = tickets.length;
  const issued = total - revoked;
  return {
    total,
    issued,
    checkedIn,
    notCheckedIn: Math.max(issued - checkedIn, 0),
    revoked,
  };
}
