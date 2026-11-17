"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { TicketLookup } from "@/components/TicketLookup";
import Countdown from "@/components/Countdown";

const BACKGROUND_URL = "/pic/background.webp";
const LOGO_URL = "/pic/logo-quqiu.webp";
const PROGRAM_URL = "/pic/program-list.webp";

// 入场遮罩只承担视觉过渡，不再充当加载门闸：
// 页面内容始终正常渲染，遮罩最多停留 LOADER_MAX_MS 后自动淡出，
// 不再等待全部图片与字体，避免网络慢时卡在「加载中」。
const LOADER_MAX_MS = 1200;
const LOADER_MIN_MS = 300;
const LOADER_FADE_MS = 400;

const ACTIVITY_TOPIC = "马到成工，共赴新元"; // 活动主题文本
const ACTIVITY_INTRODUCTION = "“马到成工，共赴新元”——在这新旧交替的璀璨之夜，让我们用跃动的音符、飞扬的舞步、真挚的剧幕与温暖的互动，串联起属于2026的闪光记忆。诚邀你与全校师生携手，在倒计时的欢呼中点亮星空，于祝福声里共迎崭新的年岁，一同开启充满希望的明天！"; // 活动介绍文本
const EVENT_TIME = "2027-01-01T00:00:00+08:00"; // ISO，用作跨年倒计时目标
const EVENT_DISPLAY = "2026年12月31日 21:50"; // 页面显示活动开始时间文本（可用格式化替换）
const ACTIVITY_LOCATION = "成都工业学院学生活动中心演播厅"; // 活动地点文本
const ACTIVITY_CHAT = "活动QQ群 · 1074370976"; // 活动咨询文本

export default function Home() {
  const [loaderMounted, setLoaderMounted] = useState(true);
  const [loaderExiting, setLoaderExiting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const startedAt = Date.now();

    const beginExit = () => {
      if (cancelled) return;
      setLoaderExiting(true);
      timers.push(
        setTimeout(() => {
          if (!cancelled) setLoaderMounted(false);
        }, LOADER_FADE_MS)
      );
    };

    // 硬上限：无论资源是否就绪，到点就开始淡出
    timers.push(setTimeout(beginExit, LOADER_MAX_MS));

    // 字体就绪可提前淡出（顺带盖住 swap 带来的字形切换），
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

  return (
    <>
      <main
      className="min-h-screen bg-scroll px-4 py-8 font-sans text-zinc-900 sm:px-6 sm:py-12 md:bg-fixed"
      style={{
        backgroundImage: `linear-gradient(180deg, rgba(255,255,255,0.4), rgba(255,255,255,0.7)), url("${BACKGROUND_URL}")`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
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

      {loaderMounted && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed inset-0 z-50 flex items-center justify-center bg-white text-[#7a0000] transition-opacity duration-300 ${
            loaderExiting ? "opacity-0" : "opacity-100"
          }`}
        >
          <div className="flex flex-col items-center gap-4">
            <div className="relative overflow-hidden rounded-full bg-[#fff6db] px-6 py-4 shadow-inner shadow-[#f2cda4]">
              <Image src={LOGO_URL} alt="曲秋书院" width={180} height={54} priority className="h-12 w-auto" />
              <span className="loader-sweep" aria-hidden />
            </div>
            <p className="text-sm font-medium">正在准备门票页面…</p>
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
      )}
    </>
  );
}
