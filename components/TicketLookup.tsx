"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "react-qr-code";

const TICKET_CACHE_KEY = "dzmp-ticket-cache";
const BRAND_LOGO_URL = "https://youke1.picui.cn/s1/2025/12/03/692fbd02f2c71.png";
const MODAL_BACKGROUND_URL = "https://youke1.picui.cn/s1/2025/12/03/692fbd02cbf54.jpg";

interface TicketResponse {
  ticket: {
    id: string;
    studentName: string;
    studentNumber: string;
    ticketCode: string | null;
    status: "issued" | "revoked" | "checked_in";
    issuedAt: string;
    updatedAt: string;
    checkedInAt: string | null;
    checkedInGate: string | null;
    checkedInVerifier: string | null;
  };
  qrPayload: string;
  qrExpiresAt: string;
}

export function TicketLookup() {
  const [formValues, setFormValues] = useState({ name: "", studentNumber: "" });
  const [state, setState] = useState<{ loading: boolean; error: string | null; ticket: TicketResponse | null }>(
    { loading: false, error: null, ticket: null }
  );
  const [refreshing, setRefreshing] = useState(false);
  const [isModalOpen, setModalOpen] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    try {
      const cachedTicket = window.localStorage.getItem(TICKET_CACHE_KEY);
      if (cachedTicket) {
        const parsedTicket = JSON.parse(cachedTicket) as TicketResponse;
        if (parsedTicket?.ticket?.id) {
          setState({ loading: false, error: null, ticket: parsedTicket });
        }
      }
    } catch (error) {
      console.warn("failed to restore ticket", error);
    }
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!isModalOpen) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, [isModalOpen]);

  const clearRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    clearRefreshTimer();
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, [clearRefreshTimer]);

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.target;
    setFormValues((prev) => ({ ...prev, [name]: value }));
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await lookup();
  };

  const lookup = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const response = await fetch("/api/tickets/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formValues),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message ?? "查询失败");
      }

      const data: TicketResponse = await response.json();
      setState({ loading: false, error: null, ticket: data });
      window.localStorage.setItem(TICKET_CACHE_KEY, JSON.stringify(data));
      setModalOpen(true);
    } catch (error) {
      setState({ loading: false, error: (error as Error).message, ticket: null });
      setModalOpen(false);
    }
  }, [formValues]);

  const refreshQr = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!state.ticket) return;
      if (!options?.silent) {
        setRefreshing(true);
        setState((prev) => ({ ...prev, error: null }));
      }
      try {
        const response = await fetch("/api/tickets/qr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: state.ticket.ticket.studentName,
            studentNumber: state.ticket.ticket.studentNumber,
          }),
        });

        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.message ?? "刷新失败");
        }
        const data: TicketResponse = await response.json();
        setState((prev) => ({ ...prev, ticket: data, loading: false, error: options?.silent ? prev.error : null }));
        window.localStorage.setItem(TICKET_CACHE_KEY, JSON.stringify(data));
      } catch (error) {
        if (options?.silent) {
          console.warn("auto refresh failed", error);
        } else {
          setState((prev) => ({ ...prev, error: (error as Error).message }));
        }
      } finally {
        if (!options?.silent) {
          setRefreshing(false);
        }
      }
    },
    [state.ticket]
  );

  const scheduleAutoRefresh = useCallback(
    (expiresAt: string) => {
      clearRefreshTimer();
      const target = new Date(expiresAt).getTime();
      if (Number.isNaN(target)) return;
      const delay = Math.max(target - Date.now(), 0);
      refreshTimerRef.current = setTimeout(() => {
        refreshQr({ silent: true });
      }, delay);
    },
    [clearRefreshTimer, refreshQr]
  );

  const qrExpiresAt = state.ticket?.qrExpiresAt;

  useEffect(() => {
    if (qrExpiresAt) {
      scheduleAutoRefresh(qrExpiresAt);
    } else {
      clearRefreshTimer();
    }
  }, [qrExpiresAt, scheduleAutoRefresh, clearRefreshTimer]);

  useEffect(() => {
    if (!qrExpiresAt) {
      setSecondsLeft(null);
      return;
    }
    const compute = () => {
      const diff = Math.max(0, Math.round((new Date(qrExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    compute();
    const interval = setInterval(compute, 1000);
    return () => clearInterval(interval);
  }, [qrExpiresAt]);

  const ticketIdentity = useMemo(() => state.ticket?.ticket && { name: state.ticket.ticket.studentName, studentNumber: state.ticket.ticket.studentNumber }, [state.ticket]);

  const startPolling = useCallback(() => {
    if (!ticketIdentity) return;
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
    }
    pollTimerRef.current = setInterval(async () => {
      try {
        const response = await fetch("/api/tickets/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: ticketIdentity.name, studentNumber: ticketIdentity.studentNumber }),
        });
        if (!response.ok) {
          return;
        }
        const data: TicketResponse = await response.json();
        setState((prev) => {
          if (!prev.ticket) {
            return prev;
          }
          const prevTicket = prev.ticket.ticket;
          const nextTicket = data.ticket;
          const hasChange =
            prevTicket.status !== nextTicket.status ||
            prevTicket.checkedInAt !== nextTicket.checkedInAt ||
            prevTicket.updatedAt !== nextTicket.updatedAt;
          if (!hasChange) {
            return prev;
          }
          window.localStorage.setItem(TICKET_CACHE_KEY, JSON.stringify(data));
          return { ...prev, ticket: data };
        });
      } catch (error) {
        console.warn("poll failed", error);
      }
    }, 1000);
  }, [ticketIdentity]);

  useEffect(() => {
    if (isModalOpen && state.ticket && !state.ticket.ticket.checkedInAt) {
      startPolling();
    } else if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, [isModalOpen, state.ticket, state.ticket?.ticket.id, state.ticket?.ticket.checkedInAt, startPolling]);

  const ticketInfo = useMemo(() => state.ticket?.ticket, [state.ticket]);

  return (
    <div className="w-full space-y-6">
      {ticketInfo && (
        <div className="flex flex-col gap-3 rounded-2xl border border-indigo-50 bg-white/80 px-4 py-3 text-sm text-zinc-600 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="text-left leading-relaxed">已找到电子门票，可随时打开弹窗查看二维码。</span>
          <button
            className="w-full rounded-full bg-[#9d0000] px-4 py-2 text-sm font-semibold text-white shadow hover:bg-[#b30000] sm:w-auto sm:px-6"
            onClick={() => setModalOpen(true)}
          >
            打开门票
          </button>
        </div>
      )}

      <form onSubmit={submit} className="grid gap-4 rounded-2xl border border-zinc-200/80 bg-white/90 p-6 shadow-sm backdrop-blur-none sm:bg-white/80 sm:backdrop-blur">
        <div className="space-y-1">
          <label className="text-sm font-medium text-zinc-600" htmlFor="name">
            姓名
          </label>
          <input
            required
            id="name"
            name="name"
            value={formValues.name}
            onChange={handleChange}
            className="w-full rounded-xl border border-zinc-200 px-4 py-3 text-base shadow-inner focus:border-indigo-500 focus:outline-none"
            placeholder="请输入姓名"
          />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium text-zinc-600" htmlFor="studentNumber">
            学号/工号
          </label>
          <input
            required
            id="studentNumber"
            name="studentNumber"
            value={formValues.studentNumber}
            onChange={handleChange}
            className="w-full rounded-xl border border-zinc-200 px-4 py-3 text-base shadow-inner focus:border-indigo-500 focus:outline-none"
            placeholder="请输入学号/工号"
          />
        </div>
        <button
          type="submit"
          disabled={state.loading}
          className="flex items-center justify-center rounded-xl bg-[#9d0000] py-3 text-base font-semibold text-white shadow-lg shadow-rose-500/30 transition hover:bg-[#b30000] disabled:cursor-not-allowed disabled:bg-rose-300"
        >
          {state.loading ? "查询中..." : "查看我的电子门票"}
        </button>
        {state.error && <p className="text-sm text-red-500">{state.error}</p>}
        <p className="text-xs text-zinc-500">
          温馨提示：数据用于领取晚会门票使用。提交姓名与学号/工号信息即视为确认遵守活动规则。
        </p>
      </form>

      {state.ticket && (
        <TicketModal
          open={isModalOpen}
          onClose={() => setModalOpen(false)}
          data={state.ticket}
          secondsLeft={secondsLeft}
          onRefresh={() => refreshQr()}
          refreshing={refreshing}
        />
      )}
    </div>
  );
}

interface TicketModalProps {
  open: boolean;
  onClose: () => void;
  data: TicketResponse;
  secondsLeft: number | null;
  onRefresh: () => void;
  refreshing: boolean;
}

function TicketModal({ open, onClose, data, secondsLeft, onRefresh, refreshing }: TicketModalProps) {
  if (!open) return null;
  const ticketInfo = data.ticket;
  const displayCode = ticketInfo.ticketCode ?? "待分配";
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/35 px-3 py-4 pt-[max(env(safe-area-inset-top),1rem)] pb-[max(env(safe-area-inset-bottom),1rem)] backdrop-blur-sm sm:bg-black/45 sm:px-6 sm:py-8 sm:backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-3xl rounded-[32px] border border-white/40 bg-white/30 p-5 shadow-2xl backdrop-blur-lg transition-all duration-300 ease-out sm:bg-white/20 sm:p-6 sm:shadow-[0_30px_90px_rgba(157,0,0,0.35)] sm:backdrop-blur-xl"
        style={{
          backgroundImage: `linear-gradient(135deg, rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0.15)), url("${MODAL_BACKGROUND_URL}")`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex-1 min-w-0 space-y-3">
            <div className="flex items-center justify-center gap-3 rounded-full border border-[#7a0000]/70 bg-[#fef3c5]/15 px-4 py-2 shadow-[0_12px_30px_rgba(254,243,197,0.25)]">
              <Image
                src={BRAND_LOGO_URL}
                alt="曲秋书院 Logo"
                width={180}
                height={52}
                priority
                className="h-10 w-auto max-w-full"
              />
            </div>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2 self-center">
            <span
              className={`rounded-full px-3 py-1 text-sm font-medium ${
                ticketInfo.status === "checked_in"
                  ? "bg-emerald-50 text-emerald-600"
                  : ticketInfo.status === "revoked"
                  ? "bg-rose-50 text-rose-600"
                  : "bg-indigo-50 text-indigo-600"
              }`}
            >
              {translateStatus(ticketInfo.status)}
            </span>
            <button
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/60 bg-white/80 text-lg font-semibold text-[#9d0000] shadow-sm transition hover:scale-105 hover:text-[#b30000]"
              type="button"
            >
              ×
            </button>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2 rounded-2xl border border-zinc-100 bg-white/60 px-3 py-1 text-xs text-zinc-500 shadow-inner overflow-x-auto whitespace-nowrap">
          <span className="font-semibold text-zinc-400">票据 ID</span>
          <span className="font-sans text-zinc-700">{ticketInfo.id}</span>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <InfoItem label="姓名" value={ticketInfo.studentName} />
          <InfoItem label="学号/工号" value={ticketInfo.studentNumber} />
          <InfoItem label="门票编号" value={displayCode} />
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-[260px_1fr]">
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-white/40 bg-gradient-to-br from-white/80 via-white/50 to-white/70 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
            <div className="rounded-2xl border border-white/70 bg-white p-3 shadow-xl sm:shadow-[0_18px_40px_rgba(0,0,0,0.15)]">
              <QRCode value={data.qrPayload} size={180} bgColor="transparent" style={{ width: "100%", height: "auto", maxWidth: 220 }} />
            </div>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="rounded-full border border-[#9d0000]/30 px-5 py-2 text-sm font-semibold text-[#9d0000] transition hover:bg-[#9d0000] hover:text-white disabled:border-zinc-200 disabled:text-zinc-400"
            >
              {refreshing ? "刷新中..." : "手动刷新二维码"}
            </button>
            <p className="text-center text-xs font-medium text-[#8c0000]/80">
              二维码将在 {secondsLeft ?? "-"} 秒后自动刷新
            </p>
            <p className="text-center text-[11px] font-medium text-[#8c0000]/70">请在入场口向检票员出示该界面</p>
          </div>
          <div className="space-y-3 text-sm text-zinc-600">
            <InfoLine label="发放时间" value={formatDate(ticketInfo.issuedAt)} />
            <InfoLine label="最近更新" value={formatDate(ticketInfo.updatedAt)} />
            <InfoLine
              label="入场状态"
              value={
                ticketInfo.checkedInAt
                  ? `已于 ${formatDate(ticketInfo.checkedInAt)} 由 ${ticketInfo.checkedInVerifier ?? "未知检票员"} 在 ${ticketInfo.checkedInGate ?? "未知闸口"} 核验`
                  : "尚未核验"
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-zinc-100 bg-zinc-50/70 px-4 py-3">
      <p className="text-xs uppercase tracking-widest text-[#8c0000]/80">{label}</p>
      <p className="text-lg font-medium text-zinc-900">{value}</p>
    </div>
  );
}

function InfoLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col rounded-xl border border-zinc-100 bg-white/60 px-4 py-3 shadow-sm">
      <span className="text-xs font-semibold text-[#8c0000]/80">{label}</span>
      <span className="text-sm font-medium text-zinc-800">{value}</span>
    </div>
  );
}

function translateStatus(status: TicketResponse["ticket"]["status"]) {
  switch (status) {
    case "issued":
      return "已发放";
    case "checked_in":
      return "已核验";
    case "revoked":
      return "已撤销";
    default:
      return status;
  }
}

function formatDate(value: string | null) {
  if (!value) return "--";
  const date = new Date(value);
  return date.toLocaleString("zh-CN", { hour12: false });
}
