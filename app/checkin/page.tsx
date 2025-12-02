import { CheckInPanel } from "@/components/CheckInPanel";

export const metadata = {
  title: "检票核验",
};

export default function CheckInPage() {
  return (
    <main className="min-h-screen bg-emerald-50/30 px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="rounded-3xl border border-white/60 bg-white/90 p-6 shadow-lg sm:p-8">
          <p className="text-xs uppercase tracking-[0.4em] text-emerald-400">Gate Control</p>
          <h1 className="mt-2 text-3xl font-bold text-emerald-900">检票员扫码核验面板</h1>
          <p className="mt-2 text-sm text-emerald-700">
            支持摄像头扫码与二维码数据录入，实时核验门票并记录闸口、检票员信息。
          </p>
        </header>
        <CheckInPanel />
      </div>
    </main>
  );
}
