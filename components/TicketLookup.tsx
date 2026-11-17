"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import QRCode from "react-qr-code";

const TICKET_CACHE_KEY = "dzmp-ticket-cache";
const CLAIM_CACHE_KEY = "dzmp-claim-ticket";
const BRAND_LOGO_URL = "/pic/logo-quqiu.webp";
const MODAL_BACKGROUND_URL = "/pic/background.webp";

const noopSubscribe = () => () => {};

function readCachedTicket(cacheKey: string) {
  try {
    return window.localStorage.getItem(cacheKey);
  } catch {
    return null;
  }
}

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
  alreadyClaimed?: boolean;
}

interface TicketLookupProps {
  mode?: "lookup" | "claim";
}

type LookupErrorState = {
  message: string;
  hint?: string;
};

type LookupError = Error & { hint?: string; status?: number };

const DEFAULT_ERROR_HINT = "请核对姓名与学号/工号信息，或稍后重试。如已成功领取，请回到票务查询再次打开二维码。";

const FALLBACK_HINT_BY_STATUS: Record<number, string> = {
  400: "请确认姓名与学号/工号填写完整，并保持与报名信息一致。",
  404: "若确认报名成功，请联系管理员核实是否已导入名单。",
  500: "系统繁忙，请稍后重试或联系管理员人工处理。",
};

function getFallbackHint(status?: number) {
  if (typeof status === "number" && FALLBACK_HINT_BY_STATUS[status]) {
    return FALLBACK_HINT_BY_STATUS[status];
  }
  return "请检查后重试，如多次失败请联系管理员。";
}

function normalizeError(error: unknown): LookupErrorState {
  if (error && typeof error === "object") {
    const known = error as LookupError;
    return {
      message: known.message ?? "查询失败，请稍后再试",
      hint: known.hint ?? getFallbackHint(known.status),
    };
  }
  if (typeof error === "string") {
    return { message: error };
  }
  return { message: "查询失败，请稍后再试" };
}

export function TicketLookup({ mode = "lookup" }: TicketLookupProps = {}) {
  const isClaimMode = mode === "claim";
  const cacheKey = isClaimMode ? CLAIM_CACHE_KEY : TICKET_CACHE_KEY;
  const [formValues, setFormValues] = useState({ name: "", studentNumber: "" });
  const [state, setState] = useState<{
    loading: boolean;
    error: LookupErrorState | null;
    ticket: TicketResponse | null;
    invalidated: boolean;
  }>({ loading: false, error: null, ticket: null, invalidated: false });
  const [refreshing, setRefreshing] = useState(false);
  const [isModalOpen, setModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);
  const [claimSuccessOpen, setClaimSuccessOpen] = useState(false);
  const [claimModalKey, setClaimModalKey] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const cachedTicketJson = useSyncExternalStore(
    noopSubscribe,
    () => readCachedTicket(cacheKey),
    () => null
  );

  const cachedTicket = useMemo(() => {
    if (!cachedTicketJson) return null;
    try {
      const parsed = JSON.parse(cachedTicketJson) as TicketResponse;
      return parsed?.ticket?.id ? parsed : null;
    } catch {
      return null;
    }
  }, [cachedTicketJson]);

  const ticket = state.ticket ?? (state.invalidated ? null : cachedTicket);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const shouldLock = isModalOpen || claimSuccessOpen;
    if (!shouldLock) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, [isModalOpen, claimSuccessOpen]);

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

  const lookup = async () => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const endpoint = isClaimMode ? "/api/claim" : "/api/tickets/lookup";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formValues),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        const err = new Error(body.message ?? "查询失败") as LookupError;
        err.hint = body.hint;
        err.status = response.status;
        throw err;
      }

      const data: TicketResponse = await response.json();
      setState({ loading: false, error: null, ticket: data, invalidated: false });
      window.localStorage.setItem(cacheKey, JSON.stringify(data));
      if (isClaimMode) {
        setClaimModalKey((key) => key + 1);
        setClaimSuccessOpen(true);
      } else {
        setModalKey((key) => key + 1);
        setModalOpen(true);
      }
    } catch (error) {
      const normalized = normalizeError(error);
      setState({ loading: false, error: normalized, ticket: null, invalidated: true });
      setModalOpen(false);
      setClaimSuccessOpen(false);
    }
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await lookup();
  };

  const refreshQr = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!ticket) return;
      if (!options?.silent) {
        setRefreshing(true);
        setState((prev) => ({ ...prev, error: null }));
      }
      try {
        const response = await fetch("/api/tickets/qr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: ticket.ticket.studentName,
            studentNumber: ticket.ticket.studentNumber,
          }),
        });

        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.message ?? "刷新失败");
        }
        const data: TicketResponse = await response.json();
        setState((prev) => ({ ...prev, ticket: data, loading: false, error: options?.silent ? prev.error : null }));
        window.localStorage.setItem(cacheKey, JSON.stringify(data));
      } catch (error) {
        if (options?.silent) {
          console.warn("auto refresh failed", error);
        } else {
          const normalized = normalizeError(error);
          setState((prev) => ({ ...prev, error: normalized }));
        }
      } finally {
        if (!options?.silent) {
          setRefreshing(false);
        }
      }
    },
    [ticket, cacheKey]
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

  const qrExpiresAt = ticket?.qrExpiresAt;

  useEffect(() => {
    if (qrExpiresAt) {
      scheduleAutoRefresh(qrExpiresAt);
    } else {
      clearRefreshTimer();
    }
  }, [qrExpiresAt, scheduleAutoRefresh, clearRefreshTimer]);

  useEffect(() => {
    if (!qrExpiresAt) return;
    const compute = () => {
      const diff = Math.max(0, Math.round((new Date(qrExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    compute();
    const interval = setInterval(compute, 1000);
    return () => clearInterval(interval);
  }, [qrExpiresAt]);

  const ticketIdentity = useMemo(() => ticket?.ticket && { name: ticket.ticket.studentName, studentNumber: ticket.ticket.studentNumber }, [ticket]);

  // 页面不可见时暂停轮询：后台标签页的请求既耗电，也白白消耗接口限流额度。
  // 回到前台时要立刻补一次二维码刷新——后台标签页的定时器会被浏览器限流，
  // 30 秒效期的二维码很可能已经过期。
  const [pageVisible, setPageVisible] = useState(true);
  const refreshOnVisibleRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    refreshOnVisibleRef.current = () => {
      if (isModalOpen && ticket) {
        void refreshQr({ silent: true });
      }
    };
  }, [isModalOpen, ticket, refreshQr]);

  useEffect(() => {
    const sync = () => {
      const visible = document.visibilityState === "visible";
      setPageVisible(visible);
      if (visible) {
        refreshOnVisibleRef.current?.();
      }
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  const startPolling = useCallback(() => {
    if (!ticketIdentity) return;
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
    }
    const POLL_INTERVAL_MS = 5000; // 轮询门票状态的时间间隔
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
          const base = prev.ticket ?? ticket;
          if (!base) {
            return prev;
          }
          const prevTicket = base.ticket;
          const nextTicket = data.ticket;
          const hasChange =
            prevTicket.status !== nextTicket.status ||
            prevTicket.checkedInAt !== nextTicket.checkedInAt ||
            prevTicket.updatedAt !== nextTicket.updatedAt;
          if (!hasChange) {
            return prev;
          }
          window.localStorage.setItem(cacheKey, JSON.stringify(data));
          return { ...prev, ticket: data };
        });
      } catch (error) {
        console.warn("poll failed", error);
      }
    }, POLL_INTERVAL_MS);
  }, [ticketIdentity, cacheKey, ticket]);

  useEffect(() => {
    if (isModalOpen && pageVisible && ticket && !ticket.ticket.checkedInAt) {
      startPolling();
    } else if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, [isModalOpen, pageVisible, ticket, startPolling]);

  const ticketInfo = useMemo(() => ticket?.ticket, [ticket]);

  const submitLabel = state.loading
    ? isClaimMode
      ? "领票中..."
      : "查询中..."
    : isClaimMode
    ? "领取我的门票"
    : "查看我的电子门票";

  const bannerText = isClaimMode ? "已领取电子门票，可随时打开弹窗查看二维码。" : "已找到电子门票，可随时打开弹窗查看二维码。";
  const bannerCta = isClaimMode ? "查看我的门票" : "打开门票";

  return (
    <div className="w-full space-y-6">
      {ticketInfo && !isClaimMode && (
        <div className="flex flex-col gap-3 rounded-2xl border border-indigo-50 bg-white/80 px-4 py-3 text-sm text-zinc-600 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="text-left leading-relaxed">
            {bannerText}
          </span>
          <button
            className="w-full rounded-full bg-[#9d0000] px-4 py-2 text-sm font-semibold text-white shadow hover:bg-[#b30000] sm:w-auto sm:px-6"
            onClick={() => {
              setModalKey((key) => key + 1);
              setModalOpen(true);
            }}
          >
            {bannerCta}
          </button>
        </div>
      )}

      {ticketInfo && isClaimMode && (
        <div className="flex flex-col gap-3 rounded-2xl border border-rose-100 bg-rose-50/70 px-4 py-4 text-sm text-[#7a0000] shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="text-left leading-relaxed">
            已成功为 <span className="font-semibold">{ticketInfo.studentName}</span> 领取电子门票，可前往首页“票务查询”使用相同信息打开二维码。
            {ticket?.alreadyClaimed && <span className="ml-2 text-xs text-emerald-600">(账号此前已领取，本次为重新获取)</span>}
          </span>
          <button
            className="w-full rounded-full border border-[#7a0000]/20 bg-white px-4 py-2 text-sm font-semibold text-[#7a0000] shadow hover:bg-white/70 sm:w-auto sm:px-6"
            onClick={() => {
              setClaimModalKey((key) => key + 1);
              setClaimSuccessOpen(true);
            }}
          >
            查看领取须知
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
          {submitLabel}
        </button>
        {state.error && (
          <div
            role="alert"
            aria-live="assertive"
            className="relative overflow-hidden rounded-2xl border border-rose-100 bg-white/95 px-4 py-3 text-sm text-rose-900 shadow-lg shadow-rose-100"
          >
            <span className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-rose-400 to-rose-600" aria-hidden />
            <div className="pl-4">
              <p className="text-xs font-semibold uppercase tracking-[0.3em] text-rose-400">提示</p>
              <p className="mt-1 font-semibold">{state.error.message}</p>
              <p className="text-xs text-rose-500">{state.error.hint ?? DEFAULT_ERROR_HINT}</p>
            </div>
          </div>
        )}
        <p className="text-xs text-zinc-500">
          {isClaimMode
            ? "提示：仅限报名成功且已导入名单的同学领取，逾期未领取的名额将自动释放。"
            : "温馨提示：数据用于领取晚会门票使用。提交姓名与学号/工号信息即视为确认遵守活动规则。"}
        </p>
      </form>

      {ticket && !isClaimMode && (
        <TicketModal
          key={modalKey}
          open={isModalOpen}
          onClose={() => setModalOpen(false)}
          data={ticket}
          secondsLeft={secondsLeft}
          onRefresh={() => refreshQr()}
          refreshing={refreshing}
        />
      )}

      {ticket && isClaimMode && (
        <ClaimSuccessModal
          key={claimModalKey}
          open={claimSuccessOpen}
          onClose={() => setClaimSuccessOpen(false)}
          ticketOwner={ticket.ticket.studentName}
          alreadyClaimed={ticket.alreadyClaimed}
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
  const { shouldRender, visible } = useModalPresence(open, 280);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y(shouldRender, onClose, dialogRef);
  if (!shouldRender) return null;
  const ticketInfo = data.ticket;
  const displayCode = ticketInfo.ticketCode ?? "待分配";
  return (
    <div
      className={`fixed inset-0 z-50 flex items-start justify-center overflow-y-auto px-3 py-4 pt-[max(env(safe-area-inset-top),1rem)] pb-[max(env(safe-area-inset-bottom),1rem)] backdrop-blur-sm transition-opacity duration-300 sm:px-6 sm:py-8 sm:backdrop-blur-md ${
        visible ? "bg-black/35 sm:bg-black/45 opacity-100" : "bg-black/20 sm:bg-black/30 opacity-0"
      }`}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="电子门票"
        tabIndex={-1}
        className={`relative w-full max-w-3xl rounded-[32px] border border-white/40 bg-white/30 p-5 shadow-2xl backdrop-blur-lg transition-all duration-300 ease-out outline-none sm:bg-white/20 sm:p-6 sm:shadow-[0_30px_90px_rgba(157,0,0,0.35)] sm:backdrop-blur-xl ${
          visible ? "translate-y-0 scale-100 opacity-100" : "translate-y-6 scale-[0.98] opacity-0"
        }`}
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

interface ClaimSuccessModalProps {
  open: boolean;
  onClose: () => void;
  ticketOwner: string;
  alreadyClaimed?: boolean;
}

function ClaimSuccessModal({ open, onClose, ticketOwner, alreadyClaimed }: ClaimSuccessModalProps) {
  const { shouldRender, visible } = useModalPresence(open, 240);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y(shouldRender, onClose, dialogRef);
  if (!shouldRender) return null;
  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center px-4 py-6 backdrop-blur-sm transition-opacity duration-300 ${
        visible ? "bg-black/40 opacity-100" : "bg-black/20 opacity-0"
      }`}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="领票结果"
        tabIndex={-1}
        className={`relative w-full max-w-lg rounded-[28px] border border-rose-100 bg-white/95 p-6 shadow-2xl outline-none transition-all duration-300 ${
          visible ? "translate-y-0 scale-100 opacity-100" : "translate-y-4 scale-95 opacity-0"
        }`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-rose-400">{alreadyClaimed ? "重新领取" : "领取成功"}</p>
            <h2 className="mt-2 text-2xl font-bold text-[#7a0000]">{ticketOwner} 的电子门票已就绪</h2>
          </div>
          <button
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-rose-100 bg-white text-lg font-semibold text-[#9d0000] shadow-sm transition hover:scale-105"
            type="button"
          >
            ×
          </button>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-zinc-600">
          {alreadyClaimed
            ? "系统检测到该账号此前已完成领取，本次为重新获取二维码权限。"
            : "感谢参与，门票信息已绑定你的学号，可在票务查询页面随时打开二维码。"}
        </p>
        <ul className="mt-4 space-y-2 rounded-2xl border border-dashed border-rose-100/80 bg-rose-50/60 p-4 text-sm text-[#7a0000]">
          <li>1. 使用同一姓名 + 学号可在首页“票务查询”查看二维码。</li>
          <li>2. 入场前请提前准备电子门票，勿截屏转发给他人。</li>
          <li>3. 如需放弃名额，请联系晚会管理员操作撤销。</li>
        </ul>
        <div className="mt-6 space-y-3 sm:flex sm:items-center sm:gap-3 sm:space-y-0">
          <Link
            href="/"
            className="inline-flex w-full justify-center rounded-2xl bg-[#9d0000] px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-rose-300/60 transition hover:bg-[#b30000]"
          >
            前往票务查询
          </Link>
          <button
            onClick={onClose}
            className="inline-flex w-full justify-center rounded-2xl border border-rose-200 px-4 py-3 text-sm font-semibold text-[#7a0000] shadow-sm hover:bg-rose-50"
            type="button"
          >
            我知道了
          </button>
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

// 弹窗可访问性：Esc 关闭 + 打开时把焦点移入弹窗、关闭后还原到触发元素。
// 未做完整的焦点圈定（Tab 仍可能移出弹窗），现场扫码使用场景下收益有限。
function useDialogA11y(
  active: boolean,
  onClose: () => void,
  ref: React.RefObject<HTMLDivElement | null>
) {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [active, onClose]);

  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.focus();
    return () => previous?.focus?.();
  }, [active, ref]);
}

function useModalPresence(open: boolean, duration = 250) {
  const [shouldRender, setShouldRender] = useState(open);
  const [visible, setVisible] = useState(false);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | null = null;
    if (open) {
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
      }
      frameRef.current = requestAnimationFrame(() => {
        setShouldRender(true);
        setVisible(true);
      });
    } else {
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
      }
      frameRef.current = requestAnimationFrame(() => setVisible(false));
      timeout = setTimeout(() => setShouldRender(false), duration);
    }
    return () => {
      if (timeout) {
        clearTimeout(timeout);
      }
      if (frameRef.current) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
  }, [open, duration]);

  return { shouldRender, visible };
}

