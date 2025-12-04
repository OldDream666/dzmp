"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface PublicTicket {
  id: string;
  studentName: string;
  studentNumber: string;
  ticketCode: string | null;
  status: "issued" | "revoked" | "checked_in";
  issuedBy: string | null;
  issuedAt: string;
  updatedAt: string;
  checkedInAt: string | null;
  checkedInGate: string | null;
  checkedInVerifier: string | null;
}

interface BulkFailure {
  row: number;
  reason: string;
}

const STORAGE_KEY = "dzmp-admin-token";
const PAGE_SIZE = 50;

export function AdminPanel() {
  const [token, setToken] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [isVerified, setIsVerified] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [tickets, setTickets] = useState<PublicTicket[]>([]);
  const [stats, setStats] = useState({ issued: 0, checkedIn: 0, notCheckedIn: 0 });
  const [loadingStats, setLoadingStats] = useState(false);
  const [issueForm, setIssueForm] = useState({
    studentName: "",
    studentNumber: "",
    issuedBy: "办公室",
  });
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [issueFeedback, setIssueFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState<string | null>(null);
  const [bulkFailures, setBulkFailures] = useState<BulkFailure[]>([]);
  const [exporting, setExporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pageRef = useRef(1);
  const searchRef = useRef("");
  const tokenRef = useRef("");

  const loadTickets = useCallback(
    async (pageOverride?: number, searchOverride?: string, tokenOverride?: string) => {
      const authToken = tokenOverride ?? tokenRef.current;
      if (!authToken) return;
      setLoadingTickets(true);
      setError(null);
      try {
        const currentPage = Math.max(pageOverride ?? pageRef.current, 1);
        const currentSearch = searchOverride ?? searchRef.current;
        const params = new URLSearchParams();
        if (currentSearch) params.set("q", currentSearch);
        params.set("limit", String(PAGE_SIZE));
        params.set("page", String(currentPage));
        const response = await fetch(`/api/admin/tickets?${params.toString()}`, {
          headers: {
            "x-admin-token": authToken,
          },
        });
        if (!response.ok) {
          throw new Error("获取门票列表失败");
        }
        const data: { tickets: PublicTicket[]; total: number; page: number; pageSize: number } = await response.json();
        setTickets(data.tickets ?? []);
        setTotalCount(data.total ?? 0);
        setPage(data.page ?? currentPage);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoadingTickets(false);
      }
    },
    []
  );

  const fetchStats = useCallback(async (tokenOverride?: string) => {
    const auth = tokenOverride ?? tokenRef.current;
    if (!auth) return;
    setLoadingStats(true);
    try {
      // Try fast stats endpoint first
      const res = await fetch("/api/admin/tickets/stats", { headers: { "x-admin-token": auth } });
      if (res.ok) {
        const body = await res.json();
        setStats({ issued: body.issued ?? 0, checkedIn: body.checkedIn ?? 0, notCheckedIn: body.notCheckedIn ?? 0 });
        return;
      }

      // Fallback: paginate through ticket list and accumulate
      // First fetch page=1 to get total
      const first = await fetch(`/api/admin/tickets?limit=${PAGE_SIZE}&page=1`, { headers: { "x-admin-token": auth } });
      if (!first.ok) throw new Error("无法获取门票统计（首轮）");
      const firstBody = await first.json();
      const total = firstBody.total ?? 0;
      let issued = 0;
      let checkedIn = 0;
      let notCheckedIn = 0;

      const processList = (items: PublicTicket[]) => {
        for (const t of items) {
          if (t.status === "issued") issued += 1;
          else if (t.status === "checked_in") checkedIn += 1;
          else if (t.status === "revoked") {
            // treat revoked as neither issued nor checked-in for this overview
          }
        }
      };

      processList(firstBody.tickets ?? []);

      const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
      for (let p = 2; p <= pages; p++) {
        const r = await fetch(`/api/admin/tickets?limit=${PAGE_SIZE}&page=${p}`, { headers: { "x-admin-token": auth } });
        if (!r.ok) break;
        const b = await r.json();
        processList(b.tickets ?? []);
      }

      // notCheckedIn = issued - checkedIn (approximation)
      notCheckedIn = Math.max(issued - checkedIn, 0);
      setStats({ issued, checkedIn, notCheckedIn });
    } catch (err) {
      console.warn("fetchStats failed", err);
    } finally {
      setLoadingStats(false);
    }
  }, []);

  const verifyToken = useCallback(
    async (candidate: string, options?: { silent?: boolean }) => {
      const trimmed = candidate.trim();
      if (!trimmed) {
        if (!options?.silent) {
          setLoginError("请输入口令");
        }
        return false;
      }
      setVerifying(true);
      try {
        const response = await fetch("/api/admin/verify", {
          method: "POST",
          headers: { "x-admin-token": trimmed },
        });
        if (!response.ok) {
          throw new Error("令牌无效或已过期");
        }
        setToken(trimmed);
        setIsVerified(true);
        window.localStorage.setItem(STORAGE_KEY, trimmed);
        if (!options?.silent) {
          setLoginError(null);
        }
        await loadTickets(1, searchRef.current, trimmed);
        return true;
      } catch (error) {
        if (!options?.silent) {
          setLoginError((error as Error).message ?? "验证失败");
        }
        window.localStorage.removeItem(STORAGE_KEY);
        setToken("");
        setIsVerified(false);
        return false;
      } finally {
        setVerifying(false);
      }
    },
    [loadTickets]
  );

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      setTokenInput(stored);
      verifyToken(stored, { silent: true });
    }
  }, [verifyToken]);

  useEffect(() => {
    if (isVerified && token) {
      // fetch stats after verified
      fetchStats(token).catch(() => {});
    } else if (!isVerified) {
      setStats({ issued: 0, checkedIn: 0, notCheckedIn: 0 });
    }
  }, [isVerified, token, fetchStats]);

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => tickets.some((ticket) => ticket.id === id)));
  }, [tickets]);

  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  useEffect(() => {
    searchRef.current = search;
  }, [search]);

  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const handleIssue = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || !isVerified) {
      setIssueFeedback("请先输入 Admin Token");
      return;
    }
    setIssueFeedback(null);
    try {
      const response = await fetch("/api/admin/issue", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-token": token,
        },
        body: JSON.stringify(issueForm),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message ?? "发放失败");
      }
      setIssueFeedback("门票已成功发放/更新");
      setIssueForm((prev) => ({ ...prev, studentName: "", studentNumber: "" }));
      await loadTickets(page, search);
      await fetchStats();
    } catch (err) {
      setIssueFeedback((err as Error).message);
    }
  };

  const handleBulkUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    if (!token || !isVerified) {
      setBulkFeedback("请先完成管理员验证");
      event.target.value = "";
      return;
    }
    const formData = new FormData();
    formData.append("file", file);
    setBulkUploading(true);
    setBulkFeedback(null);
    try {
      const response = await fetch("/api/admin/bulk-issue", {
        method: "POST",
        headers: { "x-admin-token": token },
        body: formData,
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message ?? "批量发放失败");
      }
      setBulkFeedback(`导入完成：成功 ${data.summary?.success ?? 0}/${data.summary?.total ?? 0}`);
      setBulkFailures(data.failures ?? []);
      await loadTickets(page, search);
      await fetchStats();
    } catch (err) {
      setBulkFeedback((err as Error).message);
      setBulkFailures([]);
    } finally {
      setBulkUploading(false);
      event.target.value = "";
    }
  };

  const removeTicket = useCallback(
    async (ticketId: string) => {
      if (!token) return;
      if (!window.confirm("确认永久删除该门票及其核验记录？此操作不可恢复。")) {
        return;
      }
      try {
        const response = await fetch("/api/admin/delete", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-admin-token": token,
          },
          body: JSON.stringify({ ticketId }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.message ?? "删除失败");
        }
        await loadTickets(page, search);
      } catch (err) {
        alert((err as Error).message);
      }
    },
    [token, page, search, loadTickets]
  );

  const toggleSelection = (ticketId: string) => {
    setSelectedIds((prev) =>
      prev.includes(ticketId) ? prev.filter((id) => id !== ticketId) : [...prev, ticketId]
    );
  };

  const totalPages = Math.max(Math.ceil(totalCount / PAGE_SIZE), 1);
  const allSelected = tickets.length > 0 && tickets.every((ticket) => selectedIds.includes(ticket.id));
  const hasSelection = selectedIds.length > 0;

  const toggleSelectAll = () => {
    if (!tickets.length) return;
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !tickets.some((ticket) => ticket.id === id)));
      return;
    }
    const ids = new Set(selectedIds);
    tickets.forEach((ticket) => ids.add(ticket.id));
    setSelectedIds(Array.from(ids));
  };

  const showingStart = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const showingEnd = totalCount === 0 ? 0 : Math.min(page * PAGE_SIZE, totalCount);
  const pageSummary = totalCount
    ? `第 ${page}/${totalPages} 页 | 显示 ${showingStart}-${showingEnd} / ${totalCount}`
    : "暂无门票记录";
  const canGoPrev = page > 1;
  const canGoNext = page < totalPages;

  const handleBulkDelete = useCallback(async () => {
    if (!token || !isVerified) {
      alert("请先完成管理员验证");
      return;
    }
    if (!hasSelection) {
      return;
    }
    if (!window.confirm(`确认删除 ${selectedIds.length} 张门票？该操作不可恢复。`)) {
      return;
    }
    try {
      const response = await fetch("/api/admin/bulk-delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-token": token,
        },
        body: JSON.stringify({ ticketIds: selectedIds }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message ?? "批量删除失败");
      }
      if (data.failures?.length) {
        alert(`部分删除失败：${data.failures.length} 条`);
      }
      setSelectedIds([]);
      await loadTickets(page, search);
      await fetchStats();
    } catch (error) {
      alert((error as Error).message);
    }
  }, [token, isVerified, hasSelection, selectedIds, page, search, loadTickets, fetchStats]);

  const handleExport = useCallback(async () => {
    if (!token || !isVerified) {
      alert("请先完成管理员验证");
      return;
    }
    setExporting(true);
    try {
      const response = await fetch("/api/admin/export", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-token": token,
        },
        body: JSON.stringify({ search: search.trim() || undefined }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message ?? "导出失败");
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `门票导出-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      alert((error as Error).message ?? "导出失败");
    } finally {
      setExporting(false);
    }
  }, [token, isVerified, search]);

  const handleLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await verifyToken(tokenInput);
  };

  const logout = () => {
    setToken("");
    setTokenInput("");
    setIsVerified(false);
    setTickets([]);
    window.localStorage.removeItem(STORAGE_KEY);
  };

  if (!isVerified) {
    return (
      <section className="rounded-3xl border border-indigo-100 bg-white/90 p-8 shadow-xl">
        <h2 className="text-xl font-semibold text-zinc-900">管理员验证</h2>
        <p className="mt-2 text-sm text-zinc-500">请输入后台令牌完成身份验证后再访问发放与检票数据。</p>
        <form className="mt-6 space-y-4" onSubmit={handleLogin}>
          <input
            type="password"
            className="w-full rounded-2xl border border-zinc-200 px-4 py-3"
            placeholder="Admin Token"
            value={tokenInput}
            onChange={(event) => setTokenInput(event.target.value)}
          />
          {loginError && <p className="text-sm text-red-500">{loginError}</p>}
          <button
            type="submit"
            className="w-full rounded-2xl bg-indigo-600 py-3 text-base font-semibold text-white shadow-lg shadow-indigo-500/30"
            disabled={verifying}
          >
            {verifying ? "验证中..." : "进入管理后台"}
          </button>
          <p className="text-xs text-zinc-500">口令可向信息中心或系统管理员申请，请妥善保管。</p>
        </form>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <section className="rounded-3xl border border-indigo-100 bg-white/90 p-6 shadow-xl">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-zinc-900">已验证管理员</h2>
            <p className="text-sm text-zinc-500">当前令牌已通过验证，可直接进行票务操作。</p>
          </div>
          <div className="flex items-center gap-3">
            <code className="rounded-2xl bg-zinc-100 px-3 py-1 text-sm text-zinc-500">••••••••</code>
            <button className="text-sm text-red-500" type="button" onClick={logout}>
              重新验证
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-zinc-100 bg-white/90 p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-zinc-900">实时票务统计</h2>
          <div className="text-xs text-zinc-500">{loadingStats ? "更新中..." : "最近数据"}</div>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center">
            <p className="text-sm text-zinc-500">已发放门票</p>
            <p className="mt-2 text-2xl font-bold text-zinc-900">{stats.issued}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center">
            <p className="text-sm text-emerald-600">已入场（核验）</p>
            <p className="mt-2 text-2xl font-bold text-emerald-600">{stats.checkedIn}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-center">
            <p className="text-sm text-red-600">未入场（待核验）</p>
            <p className="mt-2 text-2xl font-bold text-red-600">{stats.notCheckedIn}</p>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-emerald-100 bg-white/90 p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-semibold text-zinc-900">批量/单人发放</h2>
            <p className="text-sm text-zinc-500">学号/工号为唯一索引，重复导入会自动更新姓名、发放人字段。</p>
          </div>
          <button
            className="rounded-full border border-emerald-200 px-4 py-2 text-sm text-emerald-600 disabled:opacity-40"
            type="button"
            onClick={async () => {
              await loadTickets(page, search);
              await fetchStats();
            }}
            disabled={loadingTickets}
          >
            刷新列表
          </button>
        </div>
        <form className="mt-4 grid gap-4 md:grid-cols-2" onSubmit={handleIssue}>
          <InputField
            label="姓名"
            value={issueForm.studentName}
            onChange={(value) => setIssueForm((prev) => ({ ...prev, studentName: value }))}
          />
          <InputField
            label="学号/工号"
            value={issueForm.studentNumber}
            onChange={(value) => setIssueForm((prev) => ({ ...prev, studentNumber: value }))}
          />
          <InputField
            label="发放人"
            value={issueForm.issuedBy}
            onChange={(value) => setIssueForm((prev) => ({ ...prev, issuedBy: value }))}
          />
          <button
            type="submit"
            className="md:col-span-2 rounded-2xl bg-emerald-500 py-3 text-lg font-semibold text-white shadow-lg shadow-emerald-500/30"
          >
            发放/更新门票
          </button>
          {issueFeedback && (
            <p className="md:col-span-2 text-sm text-emerald-700">{issueFeedback}</p>
          )}
        </form>
        <div className="mt-6 rounded-2xl border border-dashed border-emerald-200 bg-emerald-50/40 p-4">
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
            <div>
              <h3 className="text-base font-semibold text-emerald-700">上传 Excel 批量发放</h3>
              <p className="text-sm text-emerald-600">模板列顺序：姓名、学号/工号、发放人。</p>
            </div>
            <label className="inline-flex cursor-pointer items-center rounded-2xl bg-white px-4 py-2 text-sm font-medium text-emerald-600 shadow">
              {bulkUploading ? "导入中..." : "选择文件"}
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={handleBulkUpload}
                disabled={bulkUploading}
              />
            </label>
          </div>
          {bulkFeedback && <p className="mt-3 text-sm text-emerald-700">{bulkFeedback}</p>}
          {!!bulkFailures.length && (
            <ul className="mt-3 space-y-1 text-xs text-red-600">
              {bulkFailures.slice(0, 5).map((failure) => (
                <li key={`${failure.row}-${failure.reason}`}>第 {failure.row} 行：{failure.reason}</li>
              ))}
              {bulkFailures.length > 5 && <li>其余 {bulkFailures.length - 5} 条错误请检查 Excel 后重试。</li>}
            </ul>
          )}
        </div>
      </section>

      <section className="rounded-3xl border border-zinc-100 bg-white/90 p-6 shadow-xl">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-zinc-900">门票总览</h2>
            <p className="text-sm text-zinc-500">可按姓名或学号/工号模糊搜索。</p>
          </div>
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <input
              className="rounded-2xl border border-zinc-200 px-4 py-2"
              placeholder="搜索姓名/学号/工号"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onBlur={() => loadTickets(1, search)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  loadTickets(1, search);
                }
              }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-zinc-500">{hasSelection ? `已选 ${selectedIds.length}` : "未选择"}</span>
              <button
                type="button"
                className="rounded-2xl border border-indigo-200 px-4 py-2 text-sm text-indigo-600 disabled:opacity-40"
                onClick={handleExport}
                disabled={exporting}
              >
                {exporting ? "导出中..." : "导出全部"}
              </button>
              <button
                type="button"
                className="rounded-2xl border border-red-200 px-4 py-2 text-sm text-red-600 disabled:opacity-40"
                onClick={handleBulkDelete}
                disabled={!hasSelection}
              >
                批量删除
              </button>
            </div>
          </div>
        </div>
        {error && <p className="mt-4 text-sm text-red-500">{error}</p>}
        <div className="mt-4 hidden overflow-x-auto rounded-2xl border border-zinc-100 md:block">
          <table className="min-w-full text-left text-sm">
            <thead>
              <tr className="text-zinc-500">
                <th className="w-12 px-3">
                  <input
                    type="checkbox"
                    aria-label="全选"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                  />
                </th>
                <th className="py-2 pr-4">姓名</th>
                <th className="py-2 pr-4">学号/工号</th>
                <th className="py-2 pr-4">门票编号</th>
                <th className="py-2 pr-4">发放人</th>
                <th className="py-2 pr-4">状态</th>
                <th className="py-2 pr-4">更新时间</th>
                <th className="py-2 pr-4">操作</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((ticket) => (
                <tr key={ticket.id} className="border-t border-zinc-100">
                  <td className="px-3">
                    <input
                      type="checkbox"
                      aria-label={`选择 ${ticket.studentName}`}
                      checked={selectedIds.includes(ticket.id)}
                      onChange={() => toggleSelection(ticket.id)}
                      className="h-4 w-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </td>
                  <td className="py-3 pr-4 font-medium text-zinc-800">{ticket.studentName}</td>
                  <td className="py-3 pr-4 text-zinc-600">{ticket.studentNumber}</td>
                  <td className="py-3 pr-4 text-zinc-600">{ticket.ticketCode ?? "-"}</td>
                  <td className="py-3 pr-4 text-zinc-600">{ticket.issuedBy ?? "-"}</td>
                  <td className="py-3 pr-4">
                    <StatusBadge status={ticket.status} />
                  </td>
                  <td className="py-3 pr-4 text-zinc-500">{formatDate(ticket.updatedAt)}</td>
                  <td className="py-3 pr-4">
                    <button className="rounded-full border border-zinc-200 px-3 py-1 text-xs text-zinc-600" onClick={() => removeTicket(ticket.id)}>
                      删除
                    </button>
                  </td>
                </tr>
              ))}
              {!loadingTickets && tickets.length === 0 && (
                <tr>
                  <td className="py-6 text-center text-zinc-500" colSpan={8}>
                    暂无数据
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p className="text-sm text-zinc-500">{pageSummary}</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="rounded-2xl border border-zinc-200 px-4 py-2 text-sm text-zinc-600 disabled:opacity-40"
              disabled={!canGoPrev || loadingTickets}
              onClick={() => loadTickets(page - 1, search)}
            >
              上一页
            </button>
            <button
              type="button"
              className="rounded-2xl border border-zinc-200 px-4 py-2 text-sm text-zinc-600 disabled:opacity-40"
              disabled={!canGoNext || loadingTickets}
              onClick={() => loadTickets(page + 1, search)}
            >
              下一页
            </button>
          </div>
        </div>
        <div className="mt-4 space-y-3 md:hidden">
          {tickets.map((ticket) => (
            <div key={ticket.id} className="rounded-2xl border border-zinc-100 bg-white/70 p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-zinc-300 text-indigo-600"
                    checked={selectedIds.includes(ticket.id)}
                    onChange={() => toggleSelection(ticket.id)}
                  />
                  <div>
                    <p className="text-base font-semibold text-zinc-900">{ticket.studentName}</p>
                    <p className="text-sm text-zinc-500">{ticket.studentNumber}</p>
                  </div>
                </label>
                <StatusBadge status={ticket.status} />
              </div>
              <dl className="mt-3 space-y-2 text-sm text-zinc-600">
                <div className="flex justify-between">
                  <dt className="text-zinc-400">门票编号</dt>
                  <dd>{ticket.ticketCode ?? "-"}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-400">发放人</dt>
                  <dd>{ticket.issuedBy ?? "-"}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-zinc-400">更新时间</dt>
                  <dd>{formatDate(ticket.updatedAt)}</dd>
                </div>
              </dl>
              <button className="mt-3 w-full rounded-2xl border border-zinc-200 py-2 text-sm text-zinc-600" onClick={() => removeTicket(ticket.id)}>
                删除
              </button>
            </div>
          ))}
          {!loadingTickets && tickets.length === 0 && (
            <p className="rounded-2xl border border-dashed border-zinc-200 py-6 text-center text-sm text-zinc-500">暂无数据</p>
          )}
        </div>
      </section>
    </div>
  );
}

function InputField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="space-y-1 text-sm text-zinc-600">
      <span>{label}</span>
      <input
        className="w-full rounded-2xl border border-zinc-200 px-4 py-2"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function StatusBadge({ status }: { status: PublicTicket["status"] }) {
  const text = status === "issued" ? "已发放" : status === "checked_in" ? "已核验" : "已撤销";
  const color =
    status === "issued" ? "bg-indigo-50 text-indigo-600" : status === "checked_in" ? "bg-emerald-50 text-emerald-600" : "bg-zinc-100 text-zinc-500";
  return <span className={`rounded-full px-3 py-1 text-xs font-semibold ${color}`}>{text}</span>;
}

function formatDate(value: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  return date.toLocaleString("zh-CN", { hour12: false });
}
