import Image from "next/image";
import { TicketLookup } from "@/components/TicketLookup";

export default function Home() {
  return (
    <main
      className="min-h-screen px-4 py-8 font-sans text-zinc-900 sm:px-6 sm:py-12"
      style={{
        backgroundImage: 'url("/pic/background.jpg")',
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundAttachment: "fixed",
      }}
    >
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10">
        <header className="rounded-3xl border border-white/70 bg-white/80 p-6 shadow-lg shadow-indigo-100 sm:p-8">
          <p className="text-xs uppercase tracking-[0.3em] text-[#9d0000]">New Year Gala 2026</p>
          <h1
            className="mt-3 text-4xl font-bold tracking-tight text-transparent"
            style={{
              color: "#000000",
              textAlign: "center",
            }}
          >
            马到成工，共赴新元
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-zinc-600">
            以“马到成工，共赴新元”为主题的元旦跨年晚会，将通过音乐、舞蹈、话剧与创意互动串联起 2025 年度的精彩瞬间，邀你与全校师生共迎跨年倒计时，见证新一年愿望开启。
          </p>
          <ul className="mt-6 grid gap-3 text-sm text-zinc-600 sm:grid-cols-3">
            <li className="rounded-2xl border border-zinc-100 bg-zinc-50/60 px-4 py-3">
              <p className="text-xs text-zinc-400">活动时间</p>
              <p className="text-base font-semibold text-zinc-900">2025/12/31 19:00</p>
            </li>
            <li className="rounded-2xl border border-zinc-100 bg-zinc-50/60 px-4 py-3">
              <p className="text-xs text-zinc-400">入场区域</p>
              <p className="text-base font-semibold text-zinc-900">学生活动中心演播厅</p>
            </li>
            <li className="rounded-2xl border border-zinc-100 bg-zinc-50/60 px-4 py-3">
              <p className="text-xs text-zinc-400">咨询</p>
              <p className="text-base font-semibold text-zinc-900">活动QQ群 · 18888888</p>
            </li>
          </ul>
          <figure className="mt-6 space-y-3 rounded-2xl border border-dashed border-indigo-200 bg-white/70 p-6 text-center">
            <div>
              <p className="text-sm font-semibold text-[#9d0000]">晚会节目单</p>
              <p className="mt-1 text-xs text-zinc-500">最新节目编排如下，具体以现场为准</p>
            </div>
            <a
              href="/pic/节目单内页.png"
              target="_blank"
              rel="noreferrer"
              className="relative mx-auto block aspect-video w-full max-w-3xl overflow-hidden rounded-2xl bg-indigo-50 ring-indigo-200 transition hover:ring-4"
            >
              <span className="sr-only">点击查看节目单大图</span>
              <Image
                src="/pic/节目单内页.png"
                alt="元旦晚会节目单"
                fill
                sizes="(max-width: 768px) 100vw, 800px"
                className="object-cover"
                priority
              />
            </a>
          </figure>
        </header>

        <TicketLookup />
      </div>
    </main>
  );
}
