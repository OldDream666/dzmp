"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IDetectedBarcode } from "@yudiel/react-qr-scanner";

const Scanner = dynamic(() => import("@yudiel/react-qr-scanner").then((mod) => mod.Scanner), {
  ssr: false,
});

type TicketStatus = "issued" | "revoked" | "checked_in";

interface TicketPayload {
  id: string;
  studentName: string;
  studentNumber: string;
  ticketCode: string | null;
  status: TicketStatus;
  checkedInAt: string | null;
  checkedInGate: string | null;
  checkedInVerifier: string | null;
}

interface ScanState {
  status: "idle" | "success" | "error" | "loading";
  message?: string;
  ticket?: TicketPayload | null;
}

export function CheckInPanel() {
  const [tokenInput, setTokenInput] = useState("");
  const [isVerified, setIsVerified] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [gate, setGate] = useState("一号门");
  const [verifier, setVerifier] = useState("");
  const [manualPayload, setManualPayload] = useState("");
  const [scanState, setScanState] = useState<ScanState>({ status: "idle" });
  const [processing, setProcessing] = useState(false);
  const [cooldownActive, setCooldownActive] = useState(false);
  const [paramsLocked, setParamsLocked] = useState(false);
  const [paramError, setParamError] = useState<string | null>(null);
  const lastScanRef = useRef<{ payload: string; timestamp: number } | null>(null);
  const cooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const SCAN_COOLDOWN = 1000;
  const SUCCESS_PAUSE = 1500;
  const ERROR_PAUSE = 900;
  const lastSuccessRef = useRef<{ ticketId: string; timestamp: number; ticket: TicketPayload | null } | null>(null);
  const SUPPRESS_WINDOW = 3000;

  const handleUnauthorized = useCallback(() => {
    setIsVerified(false);
    setLoginError("会话已过期，请重新登录");
  }, []);

  const verifyToken = useCallback(
    async (candidate: string, options?: { silent?: boolean }) => {
      const trimmed = candidate.trim();
      if (!trimmed) {
        if (!options?.silent) {
          setLoginError("请输入口令");
        }
        return false;
      }
      setVerifying(true);
      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ role: "checkin", token: trimmed }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.message ?? "口令无效或已过期");
        }
        setIsVerified(true);
        setTokenInput("");
        if (!options?.silent) {
          setLoginError(null);
        }
        return true;
      } catch (error) {
        if (!options?.silent) {
          setLoginError((error as Error).message ?? "验证失败");
        }
        setIsVerified(false);
        return false;
      } finally {
        setVerifying(false);
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    const probe = async () => {
      try {
        const response = await fetch("/api/auth/session", { credentials: "include" });
        if (!response.ok) return;
        const body = await response.json();
        if (!cancelled && body.role === "checkin") {
          setIsVerified(true);
          setLoginError(null);
        }
      } catch (error) {
        console.warn("check-in session probe failed", error);
      }
    };
    probe();
    return () => {
      cancelled = true;
    };
  }, []);

  const startCooldown = useCallback((duration: number) => {
    if (cooldownTimerRef.current) {
      clearTimeout(cooldownTimerRef.current);
    }
    setCooldownActive(true);
    cooldownTimerRef.current = setTimeout(() => {
      setCooldownActive(false);
      cooldownTimerRef.current = null;
    }, duration);
  }, []);

  useEffect(() => {
    return () => {
      if (cooldownTimerRef.current) {
        clearTimeout(cooldownTimerRef.current);
      }
    };
  }, []);

  const processPayload = useCallback(
    async (payload: string) => {
      if (!payload) {
        setScanState({ status: "error", message: "二维码为空" });
        return;
      }
      if (!isVerified) {
        setScanState({ status: "error", message: "请先完成令牌验证" });
        return;
      }
      if (!paramsLocked) {
        setScanState({ status: "error", message: "请先填写并保存现场参数" });
        return;
      }
      if (processing || cooldownActive) {
        return;
      }
      lastScanRef.current = { payload, timestamp: Date.now() };
      setProcessing(true);
      setScanState({ status: "loading" });
      let cooldownDuration = ERROR_PAUSE;
      try {
        const response = await fetch("/api/check-in", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({ qrPayload: payload, gate, verifier }),
        });

        if (response.status === 401) {
          handleUnauthorized();
          setScanState({ status: "error", message: "会话已过期，请重新登录", ticket: null });
          cooldownDuration = ERROR_PAUSE;
          return;
        }

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (
            data?.reason === "门票已核验" &&
            lastSuccessRef.current &&
            data?.ticket?.id === lastSuccessRef.current.ticketId &&
            Date.now() - lastSuccessRef.current.timestamp <= SUPPRESS_WINDOW
          ) {
            // 重复扫描刚核验过的同一张票：保持成功态，否则界面会停在「核验中」
            setScanState({
              status: "success",
              message: "核验成功",
              ticket: data.ticket ?? lastSuccessRef.current.ticket,
            });
            cooldownDuration = SUPPRESS_WINDOW;
            return;
          }
          setScanState({ status: "error", message: data.reason ?? data.message ?? "核验失败", ticket: data.ticket ?? null });
          cooldownDuration = ERROR_PAUSE;
        } else {
          setScanState({ status: "success", message: "核验成功", ticket: data.ticket });
          lastSuccessRef.current = { ticketId: data.ticket.id, timestamp: Date.now(), ticket: data.ticket };
          cooldownDuration = SUCCESS_PAUSE;
        }
      } catch (error) {
        setScanState({ status: "error", message: (error as Error).message, ticket: null });
        cooldownDuration = ERROR_PAUSE;
      } finally {
        setProcessing(false);
        startCooldown(cooldownDuration);
      }
    },
    [gate, verifier, processing, isVerified, cooldownActive, startCooldown, paramsLocked, handleUnauthorized]
  );

  const handleScan = useCallback(
    (codes: IDetectedBarcode[]) => {
      const value = codes[0]?.rawValue;
      if (!value) return;
      if (processing || cooldownActive) return;
      if (
        lastScanRef.current &&
        lastScanRef.current.payload === value &&
        Date.now() - lastScanRef.current.timestamp < SCAN_COOLDOWN
      ) {
        return;
      }
      processPayload(value);
    },
    [processPayload, processing, cooldownActive]
  );

  const statusBadge = useMemo(() => {
    if (scanState.status === "idle") return null;
    const color =
      scanState.status === "success"
        ? "bg-emerald-50 text-emerald-600 border-emerald-200"
        : scanState.status === "error"
        ? "bg-red-50 text-red-600 border-red-200"
        : "bg-indigo-50 text-indigo-600 border-indigo-200";

    return (
      <div className={`rounded-2xl border px-4 py-3 text-sm font-medium ${color}`}>
        {scanState.status === "loading" ? "核验中..." : scanState.message}
      </div>
    );
  }, [scanState]);

  const handleLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await verifyToken(tokenInput);
  };

  const logout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } catch (error) {
      console.warn("check-in logout failed", error);
    } finally {
      setTokenInput("");
      setIsVerified(false);
      setScanState({ status: "idle" });
      setManualPayload("");
      setLoginError(null);
    }
  };

  if (!isVerified) {
    return (
      <section className="rounded-3xl border border-indigo-100 bg-white/90 p-6 shadow-xl">
        <h2 className="text-xl font-semibold text-zinc-900">检票入口需验证</h2>
        <p className="mt-2 text-sm text-zinc-500">请输入管理员提供的检票口令，验证通过后才可查看扫码面板。</p>
        <form className="mt-4 space-y-4" onSubmit={handleLogin}>
          <input
            type="password"
            className="w-full rounded-2xl border border-zinc-200 px-4 py-3"
            placeholder="Admin Token"
            value={tokenInput}
            onChange={(event) => setTokenInput(event.target.value)}
          />
          {loginError && <p className="text-sm text-red-500">{loginError}</p>}
          <button
            type="submit"
            className="w-full rounded-2xl bg-indigo-600 py-3 text-base font-semibold text-white shadow-indigo-500/30"
            disabled={verifying}
          >
            {verifying ? "验证中..." : "进入检票面板"}
          </button>
        </form>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <section className="rounded-3xl border border-indigo-100 bg-white/90 p-6 shadow-xl">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-zinc-900">检票令牌已验证</h2>
            <p className="text-sm text-zinc-500">可以继续扫码核验，如需更换令牌请重新登录。</p>
          </div>
          <button className="text-sm text-red-500" type="button" onClick={logout}>
            重新验证
          </button>
        </div>
      </section>

      <section className="rounded-3xl border border-amber-100 bg-white/90 p-6 shadow-xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-zinc-900">现场参数</h2>
            <p className="text-sm text-zinc-500">请先确认闸口与检票员信息。</p>
          </div>
          {paramsLocked && (
            <button
              type="button"
              onClick={() => {
                setParamsLocked(false);
                setParamError(null);
              }}
              className="text-sm text-amber-600"
            >
              修改参数
            </button>
          )}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="text-sm text-zinc-600">
            闸口/区域
            <input
              className="mt-2 w-full rounded-2xl border border-zinc-200 px-4 py-2"
              value={gate}
              disabled={paramsLocked}
              onChange={(e) => setGate(e.target.value)}
            />
          </label>
          <label className="text-sm text-zinc-600">
            检票员
            <input
              className="mt-2 w-full rounded-2xl border border-zinc-200 px-4 py-2"
              value={verifier}
              disabled={paramsLocked}
              onChange={(e) => setVerifier(e.target.value)}
            />
          </label>
        </div>
        {!paramsLocked && (
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <button
              type="button"
              onClick={() => {
                const trimmedGate = gate.trim();
                const trimmedVerifier = verifier.trim();
                if (!trimmedGate) {
                  setParamError("请填写闸口/区域");
                  return;
                }
                if (!trimmedVerifier) {
                  setParamError("请填写检票员姓名");
                  return;
                }
                setGate(trimmedGate);
                setVerifier(trimmedVerifier);
                setParamError(null);
                setParamsLocked(true);
              }}
              className="rounded-2xl bg-amber-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-amber-500/30"
            >
              保存现场参数
            </button>
            {paramError && <p className="text-sm text-red-500">{paramError}</p>}
          </div>
        )}
        {paramsLocked && <p className="text-sm text-emerald-600">参数已保存，可进行下一步扫码核验。</p>}
      </section>

      {paramsLocked ? (
        <section className="rounded-3xl border border-emerald-100 bg-white/90 p-6 shadow-xl space-y-6">
          <h2 className="text-xl font-semibold text-zinc-900">扫码核验</h2>
          <p className="text-sm text-zinc-500">允许浏览器使用摄像头后即可开始扫描二维码，或粘贴扫码枪读取的原始内容。</p>
          <div className="overflow-hidden rounded-3xl border border-zinc-100">
            <div className="h-[320px] w-full">
              <Scanner
                onScan={handleScan}
                scanDelay={500}
                allowMultiple={false}
                paused={processing || cooldownActive}
                styles={{ container: { width: "100%", height: "100%" }, video: { width: "100%", height: "100%" } }}
              />
            </div>
          </div>
          {(processing || cooldownActive) && (
            <p className="text-xs text-zinc-500">扫码冷却中，待提示更新后继续下一位。</p>
          )}
          <div className="space-y-2">
            <label className="text-sm text-zinc-600" htmlFor="manual-payload">
              或粘贴二维码原文
            </label>
            <textarea
              id="manual-payload"
              className="w-full rounded-2xl border border-zinc-200 px-4 py-3"
              rows={3}
              value={manualPayload}
              onChange={(event) => setManualPayload(event.target.value)}
              placeholder="支持扫码枪或第三方 App 粘贴的二维码字符串"
            />
            <button
              type="button"
              onClick={() => processPayload(manualPayload)}
              className="w-full rounded-2xl bg-emerald-500 py-3 text-white"
              disabled={processing || cooldownActive}
            >
              {processing ? "核验中..." : cooldownActive ? "冷却中..." : "提交核验"}
            </button>
          </div>
          {statusBadge}
          {scanState.ticket && <TicketSnapshot ticket={scanState.ticket} />}
        </section>
      ) : (
        <section className="rounded-3xl border border-dashed border-emerald-200 bg-white/70 p-6 text-center text-sm text-zinc-500 shadow-inner">
          请先填写并保存现场参数，系统将根据已保存的闸口与检票员信息在核验记录中留痕。
        </section>
      )}
    </div>
  );
}

function TicketSnapshot({ ticket }: { ticket: TicketPayload }) {
  return (
    <div className="rounded-2xl border border-zinc-100 bg-zinc-50/80 p-4">
      <h3 className="text-sm font-semibold text-zinc-700">门票信息</h3>
      <dl className="mt-2 grid grid-cols-1 gap-3 text-sm text-zinc-600 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-zinc-400">姓名</dt>
          <dd className="font-medium text-zinc-900">{ticket.studentName}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-400">学号/工号</dt>
          <dd className="font-medium text-zinc-900">{ticket.studentNumber}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-400">门票编号</dt>
          <dd className="font-medium text-zinc-900">{ticket.ticketCode ?? "-"}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-400">状态</dt>
          <dd>{ticketStatusText(ticket.status)}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-400">核验时间</dt>
          <dd>{ticket.checkedInAt ? formatDate(ticket.checkedInAt) : "-"}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-400">闸口</dt>
          <dd>{ticket.checkedInGate ?? "-"}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-400">检票员</dt>
          <dd>{ticket.checkedInVerifier ?? "-"}</dd>
        </div>
      </dl>
    </div>
  );
}

function ticketStatusText(status: TicketStatus) {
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
  if (!value) return "-";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}
