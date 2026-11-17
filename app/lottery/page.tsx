"use client";

import { Dispatch, SetStateAction, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

interface PublicTicketLite {
  id: string;
  studentName: string;
  studentNumber: string;
  ticketCode: string | null;
  status: "checked_in" | "issued" | "revoked";
}

type LotteryCandidate = PublicTicketLite;

interface LotteryHistoryEntry {
  id: string;
  prizeLabel: string | null;
  operator: string | null;
  createdAt: string;
  ticket: PublicTicketLite;
}

type StyleWithCustomVars = React.CSSProperties & Record<`--${string}`, string | number>;

export default function LotteryPage() {
  const [tokenInput, setTokenInput] = useState("");
  const [isVerified, setIsVerified] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [candidates, setCandidates] = useState<LotteryCandidate[]>([]);
  const [history, setHistory] = useState<LotteryHistoryEntry[]>([]);
  const [loadingLists, setLoadingLists] = useState(false);

  const [themeKeyword, setThemeKeyword] = useState("马到成工 · 共赴新元");
  const [prizeLabel, setPrizeLabel] = useState("幸运观众");
  const [operatorLabel, setOperatorLabel] = useState("主持人");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [rolling, setRolling] = useState(false);
  const [highlights, setHighlights] = useState<LotteryCandidate[]>([]);
  const [lockedWinners, setLockedWinners] = useState<LotteryCandidate[]>([]);
  const [awardedIds, setAwardedIds] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [batchSize, setBatchSize] = useState(1);
  const rollFrameRef = useRef<number | null>(null);
  

  const handleUnauthorized = useCallback(() => {
    setIsVerified(false);
    setShowControls(false);
    setLoginError("会话已过期，请重新登录");
  }, []);
  const pickRandomCandidates = useCallback(
    (count: number) => {
      // 服务端已排除历史中奖者，awardedIds 覆盖两次刷新之间本轮已开出的中奖者
      const pool = candidates.filter((candidate) => !awardedIds.includes(candidate.id));
      if (!pool.length) {
        return [];
      }
      for (let i = pool.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return pool.slice(0, Math.min(count, pool.length));
    },
    [candidates, awardedIds]
  );

  const requireVerification = useMemo(() => !isVerified, [isVerified]);

  const fetchLists = useCallback(async () => {
    setLoadingLists(true);
    setErrorMessage(null);
    try {
      const [candidateRes, historyRes] = await Promise.all([
        fetch("/api/admin/lottery/candidates", { credentials: "include" }),
        fetch("/api/admin/lottery/history?limit=30", { credentials: "include" }),
      ]);
      if (candidateRes.status === 401 || historyRes.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!candidateRes.ok) {
        throw new Error("无法获取候选名单");
      }
      if (!historyRes.ok) {
        throw new Error("无法获取历史记录");
      }
      const candidateData = await candidateRes.json();
      const historyData = await historyRes.json();
      setCandidates(candidateData.candidates ?? []);
      setAwardedIds([]);
      setHistory(historyData.results ?? []);
      if ((candidateData.candidates ?? []).length === 0) {
        setStatusMessage("没有可抽取的已入场观众");
      } else {
        setStatusMessage(null);
      }
    } catch (error) {
      setErrorMessage((error as Error).message ?? "抽奖数据加载失败");
    } finally {
      setLoadingLists(false);
    }
  }, [handleUnauthorized]);

  const verifyToken = useCallback(
    async (candidate?: string, options?: { silent?: boolean }) => {
      const value = candidate ?? tokenInput;
      const trimmed = value.trim();
      if (!trimmed) {
        if (!options?.silent) {
          setLoginError("请输入管理员口令");
        }
        return false;
      }
      setVerifying(true);
      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ role: "lottery", token: trimmed }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.message ?? "令牌无效或已过期");
        }
        setTokenInput("");
        setIsVerified(true);
        void fetchLists();
        if (!options?.silent) {
          setShowControls(true);
          setStatusMessage("验证成功，正在载入抽奖名单...");
        }
        setLoginError(null);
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
    [tokenInput, fetchLists]
  );

  useEffect(() => {
    let cancelled = false;
    const probe = async () => {
      try {
        const response = await fetch("/api/auth/session", { credentials: "include" });
        if (!response.ok) return;
        const body = await response.json();
        if (!cancelled && body.role === "lottery") {
          setIsVerified(true);
          setLoginError(null);
          void fetchLists();
        }
      } catch (error) {
        console.warn("lottery session probe failed", error);
      }
    };
    probe();
    return () => {
      cancelled = true;
    };
  }, [fetchLists]);

  useEffect(() => {
    if (!rolling) {
      if (rollFrameRef.current !== null) {
        cancelAnimationFrame(rollFrameRef.current);
        rollFrameRef.current = null;
      }
      return;
    }

    // 用 requestAnimationFrame 而不是 setInterval：帧率跟随屏幕刷新，
    // 标签页不可见时浏览器会自动暂停回调，省去后台无谓的重绘。
    const FRAME_MS = 80;
    let last = 0;
    const tick = (now: number) => {
      if (now - last >= FRAME_MS) {
        last = now;
        setHighlights(pickRandomCandidates(batchSize));
      }
      rollFrameRef.current = requestAnimationFrame(tick);
    };
    rollFrameRef.current = requestAnimationFrame(tick);

    return () => {
      if (rollFrameRef.current !== null) {
        cancelAnimationFrame(rollFrameRef.current);
        rollFrameRef.current = null;
      }
    };
  }, [rolling, pickRandomCandidates, batchSize]);

  const startRolling = useCallback(() => {
    // 用过滤后的池子判断，避免全员中奖后进入 rolling 却没有任何候选人
    const nextHighlights = pickRandomCandidates(batchSize);
    if (!nextHighlights.length) {
      setStatusMessage("已没有可抽取的观众（全部已中奖或无人入场）");
      return;
    }
    setLockedWinners([]);
    setErrorMessage(null);
    setStatusMessage("抽奖进行中...");
    setHighlights(nextHighlights);
    setRolling(true);
  }, [pickRandomCandidates, batchSize]);

  const stopRolling = useCallback(() => {
    setRolling(false);
    setStatusMessage("抽奖已暂停，按 Enter 确认或重新开始");
  }, []);

  const reroll = useCallback(() => {
    setLockedWinners([]);
    setHighlights([]);
    startRolling();
  }, [startRolling]);

  const resetDisplay = useCallback(() => {
    setLockedWinners([]);
    setHighlights([]);
    setStatusMessage(null);
    setErrorMessage(null);
  }, []);

  const confirmWinner = useCallback(async () => {
    // 本轮已确认过时直接忽略，避免连按 Enter 重复提交同一批中奖者
    if (!highlights.length || confirming || lockedWinners.length) {
      return;
    }
    setConfirming(true);
    setErrorMessage(null);
    const winners = highlights.slice(0, Math.min(batchSize, highlights.length));
    const recorded: LotteryHistoryEntry[] = [];
    const recordedIds: string[] = [];

    // 已成功写入的记录要立刻同步到本地状态：正常结束、401 早退与中途失败共用，
    // 否则重试会对已中奖的票再次提交并必然触发 409
    const flushRecorded = () => {
      if (!recordedIds.length) return;
      const succeeded = recorded.map((entry) => entry.ticket);
      setRolling(false);
      setLockedWinners(succeeded);
      setHighlights(succeeded);
      setAwardedIds((prev) => [...prev, ...recordedIds]);
      setHistory((prev) => [...recorded, ...prev].slice(0, 30));
      setStatusMessage(`已抽取 ${recordedIds.length} 位观众`);
    };

    try {
      for (const winner of winners) {
        const response = await fetch("/api/admin/lottery/result", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            ticketId: winner.id,
            prizeLabel: prizeLabel || null,
            operator: operatorLabel || null,
          }),
        });
        if (response.status === 401) {
          handleUnauthorized();
          flushRecorded();
          return;
        }
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.message ?? "记录中奖失败");
        }
        const result = await response.json();
        recorded.push(result);
        recordedIds.push(winner.id);
      }
      flushRecorded();
    } catch (error) {
      flushRecorded();
      if (!recordedIds.length) {
        setStatusMessage(null);
      }
      const suffix = recordedIds.length ? `（已成功记录 ${recordedIds.length} 位，可按 R 后继续）` : "";
      setErrorMessage(`${(error as Error).message ?? "记录中奖失败"}${suffix}`);
    } finally {
      setConfirming(false);
    }
  }, [batchSize, confirming, handleUnauthorized, highlights, lockedWinners, operatorLabel, prizeLabel]);

  useEffect(() => {
    if (!isVerified) return;
    const handler = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.tagName === "INPUT" || (event.target as HTMLElement)?.tagName === "TEXTAREA") {
        return;
      }
      // 长按产生的重复事件不应反复启停抽奖或重复确认
      if (event.repeat) {
        return;
      }
      if (event.code === "KeyK" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        setShowControls((prev) => !prev);
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        if (rolling) {
          stopRolling();
        } else {
          startRolling();
        }
      }
      if (event.code === "Enter") {
        event.preventDefault();
        if (!rolling) {
          confirmWinner();
        }
      }
      if (event.code === "KeyR") {
        event.preventDefault();
        resetDisplay();
      }
      // 调整抽奖个数：上下箭头增减（Shift + 箭头 增减 5），数字键 1-9 直设，0 = 10
      if (event.code === "ArrowUp") {
        event.preventDefault();
        setBatchSize((n) => Math.min(50, n + (event.shiftKey ? 5 : 1)));
      }
      if (event.code === "ArrowDown") {
        event.preventDefault();
        setBatchSize((n) => Math.max(1, n - (event.shiftKey ? 5 : 1)));
      }
      if (/^[0-9]$/.test(event.key)) {
        const v = event.key === "0" ? 10 : Number(event.key);
        event.preventDefault();
        setBatchSize(() => Math.min(50, Math.max(1, v)));
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isVerified, rolling, startRolling, stopRolling, reroll, confirmWinner, resetDisplay, setBatchSize]);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } catch (error) {
      console.warn("lottery logout failed", error);
    } finally {
      setIsVerified(false);
      setTokenInput("");
      setShowControls(false);
      setHighlights([]);
      setLockedWinners([]);
      setRolling(false);
      setStatusMessage(null);
      setErrorMessage(null);
    }
  };

  const activeSlots = lockedWinners.length ? lockedWinners : highlights;
  const slotCount = Math.max(batchSize, activeSlots.length || 0, 1);
  const displaySlots: Array<LotteryCandidate | null> = [...activeSlots];
  while (displaySlots.length < slotCount) {
    displaySlots.push(null);
  }
  const gridColumns = Math.min(displaySlots.length, 3) || 1;

  const gridRef = useRef<HTMLDivElement | null>(null);
  const [gridOverflowing, setGridOverflowing] = useState(false);

  // 检测网格是否发生垂直溢出（需要滚动）——基于容器尺寸与内容高度稳定决定对齐，避免在抽奖时跳动
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const check = () => {
      // clientHeight may be fractional, allow tiny epsilon
      setGridOverflowing(el.scrollHeight > el.clientHeight + 1);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, [displaySlots.length, gridColumns]);

  const gridAlignStyle: React.CSSProperties = gridOverflowing
    ? { alignContent: "start" }
    : { alignContent: "center", alignItems: "center", justifyItems: "center" };
  const prizeText = prizeLabel || "幸运观众";
  const scrollDuration = Math.max(8, Math.max(4, history.length * 1.2));

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#030712] text-white lg:h-screen">
      <BackgroundGrid />
      <div className="relative z-10 mx-auto flex min-h-screen max-w-[1600px] flex-col gap-8 px-4 py-8 sm:px-8 lg:h-full lg:overflow-hidden">
        <div className="rounded-3xl border border-white/15 bg-white/5 px-6 py-4 text-center backdrop-blur">
          <p className="text-xs uppercase tracking-[0.6em] lottery-accent">Gala Theme</p>
          <p className="mt-2 text-3xl font-semibold text-white tracking-[0.25em]">{themeKeyword}</p>
        </div>
        {requireVerification && (
          <header className="flex flex-col gap-1">
            <p className="text-xs uppercase tracking-[0.4em] lottery-accent">New Year Gala 2027</p>
            <h1 className="text-3xl font-bold text-white">炫彩抽奖中心</h1>
            <p className="text-sm lottery-muted">仅限已入场观众参与</p>
          </header>
        )}

        {requireVerification ? (
          <VerifyCard verifying={verifying} tokenInput={tokenInput} onTokenChange={setTokenInput} onSubmit={() => verifyToken()} error={loginError} />
        ) : (
          <section className="grid flex-1 gap-10 overflow-hidden lg:grid-cols-[2.8fr_1fr] min-h-0">
            <div className="flex h-full min-h-0 flex-col rounded-[42px] border border-white/10 bg-black/25 px-8 py-10 backdrop-blur lg:px-16 lg:py-16">
              <div
                ref={gridRef}
                className={`grid gap-6 ${gridOverflowing ? 'overflow-y-auto lottery-scroll' : 'overflow-hidden'}`}
                style={{
                  gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))`,
                  maxHeight: '80vh',
                  minHeight: '55vh',
                  paddingRight: '8px',
                  ...gridAlignStyle,
                }}
              >
                {displaySlots.map((slot, index) => {
                  const name = slot?.studentName ?? "等待抽奖";
                  const number = slot?.studentNumber ?? "-";
                  const code = slot?.ticketCode ?? "-";
                  return (
                    <div
                      key={slot?.id ?? `placeholder-${index}`}
                      className="flex flex-col justify-between rounded-[32px] border lottery-card px-5 py-4 text-center shadow-2xl min-h-[120px] max-w-full"
                    >
                      <div>
                        <p className="text-sm uppercase tracking-[0.65em] lottery-accent">Lucky Winner</p>
                        <p className="mt-1 text-sm uppercase tracking-[0.35em] lottery-sub">{prizeText}</p>
                      </div>
                      <div>
                        <p
                          className="font-bold text-white leading-tight break-words"
                          style={{ fontSize: 'clamp(1rem, 1.8vw, 1.6rem)' }}
                        >
                          {name}
                        </p>
                        <p className="mt-1 text-sm sm:text-base lottery-muted truncate">{number}</p>
                        <p className="mt-1 text-xs lottery-sub truncate">门票编号：{code}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <WinnerWall history={history} scrollDuration={scrollDuration} prizeLabel={prizeLabel} />
          </section>
        )}
      </div>
      {!requireVerification && showControls && (
        <ControlPanel
          onClose={() => setShowControls(false)}
          onLogout={handleLogout}
          rolling={rolling}
          startRolling={startRolling}
          stopRolling={stopRolling}
          confirmWinner={confirmWinner}
          reroll={reroll}
          prizeLabel={prizeLabel}
          operatorLabel={operatorLabel}
          setPrizeLabel={setPrizeLabel}
          setOperatorLabel={setOperatorLabel}
          batchSize={batchSize}
          setBatchSize={setBatchSize}
          themeKeyword={themeKeyword}
          setThemeKeyword={setThemeKeyword}
          hasHighlights={highlights.length > 0}
          confirming={confirming}
          loadingLists={loadingLists}
          fetchLists={fetchLists}
          statusMessage={statusMessage}
          errorMessage={errorMessage}
          candidatesCount={candidates.length}
          winnersCount={history.length}
        />
      )}
    </main>
  );
}

function VerifyCard({ verifying, tokenInput, onTokenChange, onSubmit, error }: { verifying: boolean; tokenInput: string; onTokenChange: (value: string) => void; onSubmit: () => void; error: string | null }) {
  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <form onSubmit={handleSubmit} className="mx-auto w-full max-w-xl rounded-3xl border border-white/10 bg-white/10 p-8 text-white backdrop-blur">
      <h2 className="text-2xl font-semibold">管理员验证</h2>
      <p className="mt-2 text-sm text-white/60">请输入后台令牌以解锁抽奖系统。</p>
      <input
        type="password"
        value={tokenInput}
        onChange={(event) => onTokenChange(event.target.value)}
        className="mt-6 w-full rounded-2xl border border-white/20 bg-black/20 px-4 py-3 text-lg focus:border-indigo-400 focus:outline-none"
        aria-label="抽奖端口令"
        placeholder="Admin Token"
      />
      {error && <p className="mt-2 text-sm text-rose-300">{error}</p>}
      <button
        type="submit"
        disabled={verifying}
        className="mt-6 w-full rounded-2xl bg-indigo-600 py-3 text-lg font-semibold text-white shadow-lg shadow-indigo-500/30 transition hover:bg-indigo-500 disabled:bg-indigo-300"
      >
        {verifying ? "验证中..." : "进入抽奖"}
      </button>
      <p className="mt-3 text-xs text-white/50">如需协助，请联系现场技术人员。</p>
    </form>
  );
}

interface WinnerWallProps {
  history: LotteryHistoryEntry[];
  scrollDuration: number;
  prizeLabel: string;
}

/**
 * 中奖墙单独拆成 memo 组件。
 * 滚动抽奖时每 80ms 会更新一次 highlights，若不隔离，这面墙（30 条记录 × 2 份用于
 * 无缝滚动）会跟着一起重渲染，且每张卡片都会重新执行 toLocaleTimeString ——
 * 实测每秒约 750 次 Intl 格式化，开销比滚动动画本身还大。
 * 现在时间文案只在 history 或奖项变化时计算一次。
 */
const WinnerWall = memo(function WinnerWall({ history, scrollDuration, prizeLabel }: WinnerWallProps) {
  const entries = useMemo(
    () =>
      history.map((entry) => ({
        id: entry.id,
        name: entry.ticket.studentName,
        number: entry.ticket.studentNumber,
        code: entry.ticket.ticketCode ?? "-",
        prize: entry.prizeLabel ?? prizeLabel,
        time: new Date(entry.createdAt).toLocaleTimeString("zh-CN", { hour12: false }),
      })),
    [history, prizeLabel]
  );

  return (
    <div className="flex h-full min-h-0 flex-col rounded-3xl border border-white/10 bg-white/5 p-8 backdrop-blur lg:p-10">
      <h3 className="text-2xl font-semibold text-white">中奖墙</h3>
      <div className="mt-4 flex-1 pr-2 min-h-0 max-h-full overflow-hidden">
        {entries.length === 0 && <p className="text-sm text-white/50">暂无记录</p>}
        {entries.length > 0 && (
          <div className="scroll-loop" style={{ "--scroll-duration": `${scrollDuration}s` } as StyleWithCustomVars}>
            <div className="scroll-loop__inner">
              {[0, 1].map((copy) =>
                entries.map((entry) => (
                  <div key={`${entry.id}-${copy}`} className="rounded-2xl border history-card px-5 py-4">
                    <p className="text-lg font-semibold text-white">{entry.name}</p>
                    <p className="text-base text-white/70">{entry.number}</p>
                    <p className="text-xs text-white/50">门票 {entry.code}</p>
                    <div className="mt-2 flex items-center justify-between text-xs lottery-sub">
                      <span>{entry.prize}</span>
                      <span>{entry.time}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

interface ControlPanelProps {
  onClose: () => void;
  onLogout: () => void;
  rolling: boolean;
  startRolling: () => void;
  stopRolling: () => void;
  confirmWinner: () => void;
  reroll: () => void;
  prizeLabel: string;
  operatorLabel: string;
  setPrizeLabel: (value: string) => void;
  setOperatorLabel: (value: string) => void;
  batchSize: number;
  setBatchSize: Dispatch<SetStateAction<number>>;
  themeKeyword: string;
  setThemeKeyword: (value: string) => void;
  hasHighlights: boolean;
  confirming: boolean;
  loadingLists: boolean;
  fetchLists: () => Promise<void>;
  statusMessage: string | null;
  errorMessage: string | null;
  candidatesCount: number;
  winnersCount: number;
}

function ControlPanel(props: ControlPanelProps) {
  const {
    onClose,
    onLogout,
    rolling,
    startRolling,
    stopRolling,
    confirmWinner,
    reroll,
    prizeLabel,
    operatorLabel,
    setPrizeLabel,
    setOperatorLabel,
    batchSize,
    setBatchSize,
    themeKeyword,
    setThemeKeyword,
    hasHighlights,
    confirming,
    loadingLists,
    fetchLists,
    statusMessage,
    errorMessage,
    candidatesCount,
    winnersCount,
  } = props;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 py-10 text-white">
      <div className="w-full max-w-3xl rounded-3xl border border-white/20 bg-[#0b0f1c] p-8 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">控制面板</h2>
          <div className="flex items-center gap-3 text-sm text-white/70">
            <button onClick={onLogout} className="rounded-full border border-white/20 px-4 py-1 hover:text-white">
              切换令牌
            </button>
            <button onClick={onClose} className="rounded-full border border-white/20 px-4 py-1 hover:text-white">
              收起
            </button>
          </div>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-4">
          <label className="space-y-2 text-sm text-white/70 sm:col-span-2">
            <span>晚会主题词</span>
            <input
              value={themeKeyword}
              onChange={(event) => setThemeKeyword(event.target.value)}
              className="w-full rounded-2xl border border-white/20 bg-white/5 px-4 py-2 text-white focus:border-indigo-400 focus:outline-none"
            />
          </label>
          <label className="space-y-2 text-sm text-white/70">
            <span>当前奖项</span>
            <input
              value={prizeLabel}
              onChange={(event) => setPrizeLabel(event.target.value)}
              className="w-full rounded-2xl border border-white/20 bg-white/5 px-4 py-2 text-white focus:border-indigo-400 focus:outline-none"
            />
          </label>
          <label className="space-y-2 text-sm text-white/70">
            <span>主持人/操作者</span>
            <input
              value={operatorLabel}
              onChange={(event) => setOperatorLabel(event.target.value)}
              className="w-full rounded-2xl border border-white/20 bg-white/5 px-4 py-2 text-white focus:border-indigo-400 focus:outline-none"
            />
          </label>
          <label className="space-y-2 text-sm text-white/70">
            <span>每轮抽取数量</span>
            <input
              type="number"
              min={1}
              max={50}
              value={batchSize}
              onChange={(event) => setBatchSize(Math.max(1, Math.floor(Number(event.target.value) || 1)))}
              className="w-full rounded-2xl border border-white/20 bg-white/5 px-4 py-2 text-white focus:border-indigo-400 focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-4">
          <InfoStat label="待抽人数" value={candidatesCount.toString()} />
          <InfoStat label="已中奖" value={winnersCount.toString()} />
          <InfoStat label="每轮数量" value={batchSize.toString()} />
          <InfoStat label="状态" value={rolling ? "抽奖中" : "暂停"} />
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <ActionButton label={rolling ? "暂停" : "开始"} onClick={rolling ? stopRolling : startRolling} variant={rolling ? "secondary" : "primary"} />
          <ActionButton label="确认中奖" onClick={confirmWinner} disabled={!hasHighlights || rolling || confirming} />
          <ActionButton label="重新抽取" onClick={reroll} variant="ghost" />
          <button onClick={fetchLists} className="rounded-full border border-white/20 px-6 py-3 text-sm text-white/80 transition hover:text-white" disabled={loadingLists}>
            {loadingLists ? "更新中..." : "刷新名单"}
          </button>
        </div>

        <p className="mt-4 text-xs text-white/60">快捷键：Space 开始/暂停 · Enter 确认 · R 恢复默认 · Ctrl/Cmd + K 显示/关闭面板 · ↑/↓ 调整数量 · 1~0 直接选择数量（1~10）</p>
        <p className="mt-1 text-xs text-white/50">“每轮抽取数量”会在单次确认时写入对应数量的中奖记录。</p>
        {statusMessage && <p className="mt-2 text-sm lottery-sub">{statusMessage}</p>}
        {errorMessage && <p className="mt-1 text-sm text-rose-300">{errorMessage}</p>}
      </div>
    </div>
  );
}

function InfoStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center">
      <p className="text-sm text-white/60">{label}</p>
      <p className="mt-2 text-2xl font-bold text-white">{value}</p>
    </div>
  );
}

function ActionButton({ label, onClick, variant = "primary", disabled }: { label: string; onClick: () => void; variant?: "primary" | "secondary" | "ghost"; disabled?: boolean }) {
  const base = "rounded-full px-8 py-3 text-sm font-semibold transition";
  const styles = {
    primary: "bg-indigo-600 text-white hover:bg-indigo-500",
    secondary: "bg-white/10 text-white hover:bg-white/20",
    ghost: "border border-white/20 text-white/80 hover:text-white",
  } as const;
  return (
    <button onClick={onClick} disabled={disabled} className={`${base} ${styles[variant]} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
      {label}
    </button>
  );
}

function BackgroundGrid() {
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute inset-0 bg-[url('/pic/lottery-bg.webp')] bg-cover bg-center opacity-90" />
      <div className="absolute inset-0 bg-gradient-to-b from-indigo-900/40 via-transparent to-black mix-blend-overlay" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(79,70,229,0.25),_transparent_55%)]" />
      <div className="absolute inset-0 opacity-40" style={{ backgroundImage: "linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(0deg, rgba(255,255,255,0.05) 1px, transparent 1px)", backgroundSize: "80px 80px" }} />
    </div>
  );
}
