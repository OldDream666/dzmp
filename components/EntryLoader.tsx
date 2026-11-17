"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

const LOGO_URL = "/pic/logo-quqiu.webp";

// 入场遮罩只承担视觉过渡，不充当加载门闸：
// 页面内容始终正常渲染，遮罩最多停留 LOADER_MAX_MS 后自动淡出。
const LOADER_MAX_MS = 1200;
const LOADER_MIN_MS = 300;
const LOADER_FADE_MS = 400;

export function EntryLoader() {
  const [mounted, setMounted] = useState(true);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const startedAt = Date.now();

    const beginExit = () => {
      if (cancelled) return;
      setExiting(true);
      timers.push(
        setTimeout(() => {
          if (!cancelled) setMounted(false);
        }, LOADER_FADE_MS)
      );
    };

    // 硬上限：无论资源是否就绪，到点就开始淡出，避免卡在「加载中」
    timers.push(setTimeout(beginExit, LOADER_MAX_MS));

    // 字体就绪可提前淡出，顺带盖住 display:swap 引起的字形切换；
    // 但保证至少展示 LOADER_MIN_MS，避免一闪而过
    document.fonts?.ready
      ?.then(() => {
        if (cancelled) return;
        const remaining = Math.max(0, LOADER_MIN_MS - (Date.now() - startedAt));
        timers.push(setTimeout(beginExit, remaining));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, []);

  if (!mounted) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-50 flex items-center justify-center bg-white text-[#7a0000] transition-opacity duration-300 ${
        exiting ? "opacity-0" : "opacity-100"
      }`}
    >
      <div className="flex flex-col items-center gap-4">
        <div className="relative overflow-hidden rounded-full bg-[#fff6db] px-6 py-4 shadow-inner shadow-[#f2cda4]">
          <Image src={LOGO_URL} alt="曲秋书院" width={180} height={54} priority className="h-12 w-auto" />
          <span className="loader-sweep" aria-hidden />
        </div>
        <p className="text-sm font-medium">正在准备页面…</p>
      </div>
      <style jsx>{`
        .loader-sweep {
          position: absolute;
          inset: 0;
          background: linear-gradient(
            90deg,
            rgba(255, 255, 255, 0) 0%,
            rgba(255, 255, 255, 0.85) 50%,
            rgba(255, 255, 255, 0) 100%
          );
          animation: loader-sweep 1.1s ease-in-out infinite;
        }
        @keyframes loader-sweep {
          0% {
            transform: translateX(-105%);
          }
          100% {
            transform: translateX(105%);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .loader-sweep {
            animation: none;
            opacity: 0;
          }
        }
      `}</style>
    </div>
  );
}
