"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { TicketLookup } from "@/components/TicketLookup";
import Countdown from "@/components/Countdown";

const BACKGROUND_URL = "/pic/background.jpg";
const LOGO_URL = "/pic/曲秋书院logo-横-7a0000.png";
const PROGRAM_URL = "/pic/引流节目单.png";

const HERO_ASSETS = [BACKGROUND_URL, LOGO_URL, PROGRAM_URL] as const;

const ACTIVITY_TOPIC = "马到成工，共赴新元"; // 活动主题文本
const ACTIVITY_INTRODUCTION = "“马到成工，共赴新元”——在这新旧交替的璀璨之夜，让我们用跃动的音符、飞扬的舞步、真挚的剧幕与温暖的互动，串联起属于2026的闪光记忆。诚邀你与全校师生携手，在倒计时的欢呼中点亮星空，于祝福声里共迎崭新的年岁，一同开启充满希望的明天！"; // 活动介绍文本
const EVENT_TIME = "2027-01-01T00:00:00+08:00"; // ISO，用作跨年倒计时目标
const EVENT_DISPLAY = "2026年12月31日 21:50"; // 页面显示活动开始时间文本（可用格式化替换）
const ACTIVITY_LOCATION = "成都工业学院学生活动中心演播厅"; // 活动地点文本
const ACTIVITY_CHAT = "活动QQ群 · 1074370976"; // 活动咨询文本

export default function Home() {
  const [progress, setProgress] = useState(0);
  const [showLoader, setShowLoader] = useState(true);

  const trackedAssets = useMemo(() => HERO_ASSETS, []);
  const isReady = progress >= 1;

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
    if (!isReady) return;
    const timer = setTimeout(() => setShowLoader(false), 500);
    return () => clearTimeout(timer);
  }, [isReady]);

  return (
    <>
      <main
      className={`min-h-screen bg-scroll px-4 py-8 font-sans text-zinc-900 transition-opacity duration-500 sm:px-6 sm:py-12 md:bg-fixed ${
        isReady ? "opacity-100" : "opacity-0"
      } ${isReady ? "" : "pointer-events-none"}`}
      style={{
        backgroundImage: `linear-gradient(180deg, rgba(255,255,255,0.4), rgba(255,255,255,0.7)), url("${BACKGROUND_URL}")`,
        backgroundSize: "cover",
        backgroundPosition: "center",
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
                <span className="text-xs uppercase tracking-[0.33em] text-[#9d0000]">2027 元旦·跨年晚会</span>
              </div>
            </div>

              <div className="space-y-4 text-center sm:text-left">
              <h1 className="text-[2.2rem] font-bold leading-tight text-[#7a0000] sm:text-[2.2rem]">{ACTIVITY_TOPIC}</h1>
              <p className="text-base text-zinc-600 sm:text-lg">
                {ACTIVITY_INTRODUCTION}
              </p>

              <div className="mt-4 flex justify-center sm:justify-start">
                <Countdown target={EVENT_TIME} />
              </div>
            </div>

            <ul className="grid gap-4 text-sm text-zinc-600 sm:grid-cols-3">
              {[
                { label: "活动时间", value: EVENT_DISPLAY },
                { label: "入场区域", value: ACTIVITY_LOCATION },
                { label: "咨询", value: ACTIVITY_CHAT },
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
