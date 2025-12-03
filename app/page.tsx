"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { TicketLookup } from "@/components/TicketLookup";

const BACKGROUND_URL = "https://youke1.picui.cn/s1/2025/12/03/692fbd02cbf54.jpg";
const LOGO_URL = "https://youke1.picui.cn/s1/2025/12/03/692fbd02f2c71.png";
const PROGRAM_URL = "https://youke1.picui.cn/s1/2025/12/03/692fbd096a9db.png";

const HERO_ASSETS = [BACKGROUND_URL, LOGO_URL, PROGRAM_URL] as const;

export default function Home() {
  const [progress, setProgress] = useState(0);
  const [isReady, setIsReady] = useState(false);
  const [showLoader, setShowLoader] = useState(true);

  const trackedAssets = useMemo(() => HERO_ASSETS, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let completed = 0;
    let cancelled = false;
    const total = trackedAssets.length + 1 || 1; // +1 for font

    const update = () => {
      if (cancelled) return;
      completed += 1;
      setProgress((prev) => Math.max(prev, Math.min(completed / total, 1)));
    };

    const loaders = trackedAssets.map((src) => {
      const img = new window.Image();
      img.onload = update;
      img.onerror = update;
      img.src = src;
      return img;
    });

    const handleLoad = () => {
      if (!cancelled) {
        setProgress(1);
      }
    };

    const handleFonts = () => {
      if (cancelled) return;
      completed += 1;
      setProgress((prev) => Math.max(prev, Math.min(completed / total, 1)));
    };

    if (document.fonts?.ready) {
      document.fonts.ready.then(handleFonts).catch(handleFonts);
    } else {
      handleFonts();
    }

    if (document.readyState === "complete") {
      handleLoad();
    } else {
      window.addEventListener("load", handleLoad);
    }

    return () => {
      cancelled = true;
      window.removeEventListener("load", handleLoad);
      document.fonts?.ready?.then(() => {}).catch(() => {});
      loaders.forEach((img) => {
        img.onload = null;
        img.onerror = null;
      });
    };
  }, [trackedAssets]);

  useEffect(() => {
    if (progress >= 1) {
      setIsReady(true);
    }
  }, [progress]);

  useEffect(() => {
    if (!isReady) return;
    const timer = setTimeout(() => setShowLoader(false), 500);
    return () => clearTimeout(timer);
  }, [isReady]);

  return (
    <>
      <main
      className={`min-h-screen bg-fixed px-4 py-8 font-sans text-zinc-900 transition-opacity duration-500 sm:px-6 sm:py-12 ${
        isReady ? "opacity-100" : "opacity-0"
      } ${isReady ? "" : "pointer-events-none"}`}
      style={{
        backgroundImage: `linear-gradient(180deg, rgba(255,255,255,0.4), rgba(255,255,255,0.7)), url("${BACKGROUND_URL}")`,
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundAttachment: "fixed",
      }}
      aria-busy={!isReady}
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10">
        <header className="relative overflow-hidden rounded-[32px] border border-white/60 bg-white/70 p-6 shadow-none backdrop-blur-sm sm:bg-white/60 sm:shadow-[0_25px_60px_rgba(157,0,0,0.15)] sm:backdrop-blur">
          <div className="absolute inset-0 bg-gradient-to-br from-white/70 via-white/30 to-transparent" aria-hidden />
          <div className="relative space-y-6">
            <div className="flex flex-wrap items-center justify-center gap-3 sm:justify-start">
              <div className="flex items-center gap-3 rounded-full border border-[#fef3c5]/60 bg-[#fff6db]/70 px-4 py-2 text-sm font-semibold text-[#a24646]">
                <Image src={LOGO_URL} alt="曲秋书院" width={120} height={36} className="h-8 w-auto" priority />
                <span className="text-xs uppercase tracking-[0.33em] text-[#9d0000]">2026 元旦·跨年晚会</span>
              </div>
            </div>

            <div className="space-y-4 text-center sm:text-left">
              <h1 className="text-[2.2rem] font-bold leading-tight text-[#7a0000] sm:text-[2.2rem]">马到成工，共赴新元</h1>
              <p className="text-base text-zinc-600 sm:text-lg">
                以“马到成工，共赴新元”为主题的元旦跨年晚会，将通过音乐、舞蹈、话剧与创意互动串联起 2025 年度的精彩瞬间，邀你与全校师生共迎跨年倒计时，见证新一年愿望开启。
              </p>
            </div>

            <ul className="grid gap-4 text-sm text-zinc-600 sm:grid-cols-3">
              {[
                { label: "活动时间", value: "2025/12/31 19:00" },
                { label: "入场区域", value: "学生活动中心演播厅" },
                { label: "咨询", value: "活动QQ群 · 18888888" },
              ].map((item) => (
                <li key={item.label} className="rounded-2xl border border-white/50 bg-white/70 px-4 py-4 shadow-inner shadow-white/40">
                  <p className="text-xs font-semibold text-[#8c0000]/80">{item.label}</p>
                  <p className="mt-1 text-lg font-semibold text-zinc-900">{item.value}</p>
                </li>
              ))}
            </ul>

            <div className="grid gap-4 sm:grid-cols-[1.1fr_0.9fr]">
              <figure className="space-y-3 rounded-2xl border border-dashed border-[#9d0000]/30 bg-white/80 p-6">
                <div>
                  <p className="text-sm font-semibold text-[#9d0000]">晚会节目单</p>
                  <p className="mt-1 text-xs text-zinc-500">最新节目编排如下，具体以现场为准</p>
                </div>
                <a
                  href={PROGRAM_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="relative block aspect-video w-full overflow-hidden rounded-2xl bg-indigo-50 ring-indigo-200 transition hover:ring-4"
                >
                  <span className="sr-only">点击查看节目单大图</span>
                  <Image
                    src={PROGRAM_URL}
                    alt="元旦晚会节目单"
                    fill
                    sizes="(max-width: 768px) 100vw, 600px"
                    className="object-cover"
                    priority
                  />
                </a>
              </figure>

              <div className="flex flex-col justify-between rounded-2xl border border-[#9d0000]/20 bg-gradient-to-br from-[#9d0000] to-[#c93333] p-5 text-white shadow-lg">
                <div className="space-y-2">
                  <p className="text-sm uppercase tracking-[0.3em] text-white/70">提醒</p>
                  <p className="text-2xl font-semibold">提前 20 分钟进场</p>
                  <p className="text-sm text-white/80">请提前准备好电子门票，现场需配合工作人员完成门票核验。</p>
                  <p className="text-sm text-white/80">
                    抽奖活动将在
                    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-600">已核验</span>
                    的观众中进行，务必完成门票核验！
                  </p>
                </div>
                <div className="mt-4 grid gap-2 text-sm sm:flex sm:flex-wrap sm:gap-3">
                  <span className="rounded-full border border-white/50 px-4 py-1 text-center sm:w-auto">本人入场</span>
                  <span className="rounded-full border border-white/50 px-4 py-1 text-center sm:w-auto">禁止倒卖</span>
                  <span className="rounded-full border border-white/50 px-4 py-1 text-center sm:w-auto">文明观演</span>
                </div>
              </div>
            </div>
          </div>
        </header>

        <TicketLookup />
      </div>
      </main>
      {showLoader && (
        <>
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-white text-[#7a0000]">
            <div className="flex flex-col items-center gap-4">
              <div className="relative overflow-hidden rounded-full bg-[#fff6db] px-6 py-4 shadow-inner shadow-[#f2cda4]">
                <Image src={LOGO_URL} alt="曲秋书院" width={180} height={54} priority className="h-12 w-auto" />
                <span
                  className={`loading-mask ${isReady ? "loading-mask--exit" : ""}`}
                  style={{ transform: `translateX(${progress * 100}%)` }}
                  aria-hidden
                />
              </div>
              <p className="text-sm font-medium">资源加载中 {Math.round(progress * 100)}%</p>
            </div>
          </div>
          <style jsx>{`
            .loading-mask {
              position: absolute;
              inset: 0;
              background: linear-gradient(90deg, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0.4) 50%, rgba(255,255,255,0));
              transform: translateX(-105%);
              transition: transform 0.4s ease-out, opacity 0.4s ease-out;
            }
            .loading-mask--exit {
              transform: translateX(120%);
              opacity: 0;
            }
          `}</style>
        </>
      )}
    </>
  );
}
