"use client";

import { useEffect, useState } from "react";

interface CountdownProps {
  target: string; // ISO date string with optional timezone
}

function pad(n: number) {
  return n.toString().padStart(2, "0");
}

export default function Countdown({ target }: CountdownProps) {
  const targetDate = new Date(target);
  const [now, setNow] = useState<Date>(new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const diff = Math.max(0, targetDate.getTime() - now.getTime());
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / (24 * 3600));
  const hours = Math.floor((totalSeconds % (24 * 3600)) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (diff <= 0) {
    return (
      <div className="inline-flex items-center rounded-xl bg-white/90 px-4 py-2 text-sm font-semibold text-[#7a0000] shadow-sm">
        曲秋书院祝您：2026新年快乐！🎉
      </div>
    );
  }

  // Display logic:
  // - If days > 0: show "X天 HH:MM:SS"
  // - Else if hours > 0: show "HH:MM:SS"
  // - Else if minutes > 0: show "MM分:SS秒"
  // - Else: show "SS秒"

  const showDays = days > 0;
  const showHours = !showDays && hours > 0;
  const showMinutesOnly = !showDays && hours === 0 && minutes > 0;
  const showSecondsOnly = !showDays && hours === 0 && minutes === 0;

  return (
    <div className="inline-flex flex-col items-center rounded-xl bg-white/90 px-3 py-2 text-sm font-semibold text-[#7a0000] shadow-sm">
      <div className="mb-1 text-xl font-bold text-[#9d0000]">🎉跨年倒计时⏰</div>

      <div className="flex items-center gap-2">
        {showDays && (
          <span suppressHydrationWarning className="rounded-md bg-[#fff6db] px-2 py-1 text-sm font-bold text-[#9d0000]">{days}天</span>
        )}

        {showDays || hours > 0 ? (
          // HH:MM:SS
          <div className="flex items-center gap-1">
            <span suppressHydrationWarning className="rounded-md bg-white px-2 py-1 text-xs font-medium">{pad(hours)}</span>
            <span className="text-xs text-zinc-400">:</span>
            <span suppressHydrationWarning className="rounded-md bg-white px-2 py-1 text-xs font-medium">{pad(minutes)}</span>
            <span className="text-xs text-zinc-400">:</span>
            <span suppressHydrationWarning className="rounded-md bg-white px-2 py-1 text-xs font-medium">{pad(seconds)}</span>
          </div>
        ) : showMinutesOnly ? (
          // MM分:SS秒
          <div className="flex items-center gap-1">
            <span suppressHydrationWarning className="rounded-md bg-white px-3 py-1 text-sm font-medium">{minutes}分</span>
            <span className="text-xs text-zinc-400">:</span>
            <span suppressHydrationWarning className="rounded-md bg-white px-3 py-1 text-sm font-medium">{pad(seconds)}秒</span>
          </div>
        ) : (
          // SS秒
          <div className="flex items-center gap-1">
            <span suppressHydrationWarning className="rounded-md bg-white px-3 py-1 text-lg font-medium">{seconds}秒</span>
          </div>
        )}
      </div>
    </div>
  );
}
