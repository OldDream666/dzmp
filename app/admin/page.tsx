import { AdminPanel } from "@/components/AdminPanel";

export const metadata = {
  title: "门票管理后台",
};

export default function AdminPage() {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="rounded-3xl border border-white/70 bg-white/90 p-6 shadow-lg sm:p-8">
          <p className="text-xs uppercase tracking-[0.3em] text-slate-400">Admin Console</p>
          <h1 className="mt-2 text-3xl font-bold text-slate-900">晚会电子票 · 管理中心</h1>
          <p className="mt-2 text-sm text-slate-500">
            通过口令授权后，可批量导入门票信息、查看实时状态并执行撤销等操作。
          </p>
        </header>
        <AdminPanel />
      </div>
    </main>
  );
}
