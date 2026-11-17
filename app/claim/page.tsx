import Image from "next/image";
import { EntryLoader } from "@/components/EntryLoader";
import { TicketLookup } from "@/components/TicketLookup";

const BACKGROUND_URL = "/pic/background.webp";
const LOGO_URL = "/pic/logo-quqiu.webp";

export default function ClaimPage() {
  return (
    <>
      <main
        className="min-h-screen bg-scroll px-4 py-10 font-sans text-zinc-900 sm:px-6 md:bg-fixed"
        style={{
          backgroundImage: `linear-gradient(180deg, rgba(255,255,255,0.55), rgba(255,255,255,0.82)), url("${BACKGROUND_URL}")`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      >
      <div className="mx-auto max-w-3xl space-y-8">
        <header className="rounded-3xl border border-white/70 bg-white/80 p-6 shadow-[0_25px_60px_rgba(157,0,0,0.12)] backdrop-blur-sm">
          <div className="mb-5 flex flex-wrap items-center justify-center gap-3 sm:justify-start">
            <div className="flex items-center gap-3 rounded-full border border-[#fef3c5]/60 bg-[#fff6db]/70 px-3 py-1.5 text-sm font-semibold text-[#a24646]">
              <Image src={LOGO_URL} alt="曲秋书院" width={120} height={36} className="h-8 w-auto" priority />
              <span className="text-xs uppercase tracking-[0.33em] text-[#9d0000]">2027 元旦·跨年晚会</span>
            </div>
          </div>
          <h1 className="mt-3 text-center text-3xl font-bold text-[#7a0000]">晚会门票领取</h1>
          <p className="mt-3 text-sm leading-relaxed text-zinc-600">
            本页面仅对已通过二课报名审核且被导入“待领票名单”的同学开放。请输入与报名一致的姓名与学号完成领票；
            未在截止时间前领取的名额将被自动释放给候补同学。
          </p>
          <ul className="mt-4 space-y-2 rounded-2xl border border-dashed border-rose-100/70 bg-rose-50/40 p-1.5 text-sm text-[#8c0000]">
            <li>1. 报名成功 → 加入活动QQ群获取领票链接；</li>
            <li>2. 在此页面输入姓名 + 学号进行验证并领取门票；</li>
            <li>3. 领取后请前往首页“票务查询”使用相同信息打开二维码。</li>
          </ul>
        </header>

        <section className="rounded-3xl border border-white/80 bg-white/95 p-6 shadow-lg shadow-rose-100/60">
          <TicketLookup mode="claim" />
        </section>
      </div>
      </main>

      <EntryLoader />
    </>
  );
}
