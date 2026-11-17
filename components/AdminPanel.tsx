"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { summarizeTickets } from "@/lib/stats";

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

interface ClaimantEntry {
  id: string;
  studentName: string;
  studentNumber: string;
  origin: string | null;
  importedAt: string;
  claimedAt: string | null;
  claimedTicketId: string | null;
}

type ClaimantFilter = "all" | "claimed" | "unclaimed";
type Notice = { tone: "success" | "error"; message: string };

const PAGE_SIZE = 50;
const CLAIMANT_PAGE_SIZE = 50;

export function AdminPanel() {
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
  const [issueFeedback, setIssueFeedback] = useState<Notice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState<Notice | null>(null);
  const [bulkFailures, setBulkFailures] = useState<BulkFailure[]>([]);
  const [claimImporting, setClaimImporting] = useState(false);
  const [claimImportFeedback, setClaimImportFeedback] = useState<string | null>(null);
  const [claimImportFailures, setClaimImportFailures] = useState<BulkFailure[]>([]);
  const [showClaimantForm, setShowClaimantForm] = useState(false);
  const [claimantForm, setClaimantForm] = useState({ studentName: "", studentNumber: "", origin: "" });
  const [addingClaimant, setAddingClaimant] = useState(false);
  const [claimantFormFeedback, setClaimantFormFeedback] = useState<{ message: string; tone: "success" | "error" } | null>(null);
  const [claimants, setClaimants] = useState<ClaimantEntry[]>([]);
  const [claimantTotals, setClaimantTotals] = useState({ total: 0, claimed: 0, unclaimed: 0 });
  const [claimantPage, setClaimantPage] = useState(1);
  const [claimantTotalCount, setClaimantTotalCount] = useState(0);
  const [claimantLoading, setClaimantLoading] = useState(false);
  const [claimantError, setClaimantError] = useState<string | null>(null);
  const [claimantSearch, setClaimantSearch] = useState("");
  const [claimantFilter, setClaimantFilter] = useState<ClaimantFilter>("all");
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [activePanel, setActivePanel] = useState<"claimants" | "tickets">("claimants");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const claimFileInputRef = useRef<HTMLInputElement | null>(null);
  const pageRef = useRef(1);
  const searchRef = useRef("");
  const claimantPageRef = useRef(1);
  const claimantSearchRef = useRef("");
  const claimantFilterRef = useRef<ClaimantFilter>("all");
  const handleUnauthorized = useCallback(() => {
    setIsVerified(false);
    setLoginError("会话已过期，请重新登录");
    setStats({ issued: 0, checkedIn: 0, notCheckedIn: 0 });
    setClaimants([]);
    setClaimantTotals({ total: 0, claimed: 0, unclaimed: 0 });
    setClaimantPage(1);
    setClaimantTotalCount(0);
  }, []);

  const loadTickets = useCallback(
    async (pageOverride?: number, searchOverride?: string) => {
      setLoadingTickets(true);
      setError(null);
      try {
        const currentPage = Math.max(pageOverride ?? pageRef.current, 1);
        const currentSearch = searchOverride ?? searchRef.current;
        const params = new URLSearchParams();
        if (currentSearch) params.set("q", currentSearch);
        params.set("limit", String(PAGE_SIZE));
        params.set("page", String(currentPage));
        const response = await fetch(`/api/admin/tickets?${params.toString()}`, { credentials: "include" });
        if (response.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!response.ok) {
          throw new Error("获取门票列表失败");
        }
        const data: { tickets: PublicTicket[]; total: number; page: number; pageSize: number } = await response.json();
        const nextTickets = data.tickets ?? [];
        setTickets(nextTickets);
        setTotalCount(data.total ?? 0);
        setPage(data.page ?? currentPage);
        setSelectedIds((prev) => prev.filter((id) => nextTickets.some((ticket) => ticket.id === id)));
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoadingTickets(false);
      }
    },
    [handleUnauthorized]
  );

  const loadClaimants = useCallback(
    async (pageOverride?: number, searchOverride?: string, filterOverride?: ClaimantFilter) => {
      setClaimantLoading(true);
      setClaimantError(null);
      try {
        const currentPage = Math.max(pageOverride ?? claimantPageRef.current, 1);
        const currentSearch = searchOverride ?? claimantSearchRef.current;
        const currentFilter = filterOverride ?? claimantFilterRef.current;
        const params = new URLSearchParams();
        params.set("limit", String(CLAIMANT_PAGE_SIZE));
        params.set("page", String(currentPage));
        if (currentSearch) params.set("q", currentSearch);
        if (currentFilter !== "all") params.set("claimed", currentFilter);
        const response = await fetch(`/api/admin/claimants?${params.toString()}`, { credentials: "include" });
        if (response.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!response.ok) {
          throw new Error("获取领票名单失败");
        }
        const data: {
          claimants: ClaimantEntry[];
          total: number;
          page: number;
          pageSize: number;
          stats?: { total: number; claimed: number; unclaimed: number };
        } = await response.json();
        setClaimants(data.claimants ?? []);
        setClaimantTotalCount(data.total ?? 0);
        setClaimantPage(data.page ?? currentPage);
        const stats = data.stats ?? { total: data.total ?? 0, claimed: 0, unclaimed: data.total ?? 0 };
        setClaimantTotals({
          total: stats.total ?? 0,
          claimed: stats.claimed ?? 0,
          unclaimed: stats.unclaimed ?? Math.max((stats.total ?? 0) - (stats.claimed ?? 0), 0),
        });
      } catch (err) {
        setClaimantError((err as Error).message);
      } finally {
        setClaimantLoading(false);
      }
    },
    [handleUnauthorized]
  );

  const fetchStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const res = await fetch("/api/admin/tickets/stats", { credentials: "include" });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (res.ok) {
        const body = await res.json();
        setStats({ issued: body.issued ?? 0, checkedIn: body.checkedIn ?? 0, notCheckedIn: body.notCheckedIn ?? 0 });
        return;
      }

      const first = await fetch(`/api/admin/tickets?limit=${PAGE_SIZE}&page=1`, { credentials: "include" });
      if (first.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!first.ok) throw new Error("无法获取门票统计（首轮）");
      const firstBody = await first.json();
      const total = firstBody.total ?? 0;
      const collected: PublicTicket[] = [...((firstBody.tickets ?? []) as PublicTicket[])];

      const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
      for (let p = 2; p <= pages; p += 1) {
        const r = await fetch(`/api/admin/tickets?limit=${PAGE_SIZE}&page=${p}`, { credentials: "include" });
        if (r.status === 401) {
          handleUnauthorized();
          return;
        }
        if (!r.ok) break;
        const b = await r.json();
        collected.push(...((b.tickets ?? []) as PublicTicket[]));
      }

      const summary = summarizeTickets(collected);
      setStats({ issued: summary.issued, checkedIn: summary.checkedIn, notCheckedIn: summary.notCheckedIn });
    } catch (err) {
      console.warn("fetchStats failed", err);
      setNotice({ tone: "error", message: "统计加载失败，页面上的统计数字可能不准确" });
    } finally {
      setLoadingStats(false);
    }
  }, [handleUnauthorized]);

  const bootstrapData = useCallback(async () => {
    await Promise.all([
      loadTickets(1, searchRef.current),
      loadClaimants(1, claimantSearchRef.current, claimantFilterRef.current),
      fetchStats(),
    ]);
  }, [fetchStats, loadClaimants, loadTickets]);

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
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ role: "admin", token: trimmed }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.message ?? "令牌无效或已过期");
        }
        setIsVerified(true);
        setTokenInput("");
        if (!options?.silent) {
          setLoginError(null);
        }
        await bootstrapData();
        return true;
      } catch (error) {
        if (!options?.silent) {
          setLoginError((error as Error).message ?? "验证失败");
        }
        setIsVerified(false);
        return false;
      } finally {
        setVerifying(false);
      }
    },
    [bootstrapData]
  );

  useEffect(() => {
    let cancelled = false;
    const probe = async () => {
      try {
        const response = await fetch("/api/auth/session", { credentials: "include" });
        if (!response.ok) return;
        const body = await response.json();
        if (!cancelled && body.role === "admin") {
          setIsVerified(true);
          setLoginError(null);
          await bootstrapData();
        }
      } catch (error) {
        console.warn("session probe failed", error);
      }
    };
    probe();
    return () => {
      cancelled = true;
    };
  }, [bootstrapData]);

  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  useEffect(() => {
    searchRef.current = search;
  }, [search]);
  useEffect(() => {
    claimantPageRef.current = claimantPage;
  }, [claimantPage]);

  useEffect(() => {
    claimantSearchRef.current = claimantSearch;
  }, [claimantSearch]);

  useEffect(() => {
    claimantFilterRef.current = claimantFilter;
  }, [claimantFilter]);

  const handleIssue = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isVerified) {
      setIssueFeedback({ tone: "error", message: "请先完成管理员验证" });
      return;
    }
    setIssueFeedback(null);
    setIssuing(true);
    try {
      const response = await fetch("/api/admin/issue", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify(issueForm),
      });
      if (response.status === 401) {
        handleUnauthorized();
        setIssueFeedback({ tone: "error", message: "会话已过期，请重新登录" });
        return;
      }
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message ?? "发放失败");
      }
      setIssueFeedback({ tone: "success", message: "门票已成功发放/更新" });
      setIssueForm((prev) => ({ ...prev, studentName: "", studentNumber: "" }));
      await loadTickets(page, search);
      await fetchStats();
    } catch (err) {
      setIssueFeedback({ tone: "error", message: (err as Error).message });
    } finally {
      setIssuing(false);
    }
  };

  const handleBulkUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    if (!isVerified) {
      setBulkFeedback({ tone: "error", message: "请先完成管理员验证" });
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
        credentials: "include",
        body: formData,
      });
      if (response.status === 401) {
        handleUnauthorized();
        setBulkFeedback({ tone: "error", message: "会话已过期，请重新登录" });
        return;
      }
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message ?? "批量发放失败");
      }
      setBulkFeedback({ tone: "success", message: `导入完成：成功 ${data.summary?.success ?? 0}/${data.summary?.total ?? 0}` });
      setBulkFailures(data.failures ?? []);
      await loadTickets(page, search);
      await fetchStats();
    } catch (err) {
      setBulkFeedback({ tone: "error", message: (err as Error).message });
      setBulkFailures([]);
    } finally {
      setBulkUploading(false);
      event.target.value = "";
    }
  };

  const handleClaimImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    if (!isVerified) {
      setClaimImportFeedback("请先完成管理员验证");
      event.target.value = "";
      return;
    }
    const formData = new FormData();
    formData.append("file", file);
    setClaimImporting(true);
    setClaimImportFeedback(null);
    try {
      const response = await fetch("/api/admin/claimants/import", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      if (response.status === 401) {
        handleUnauthorized();
        setClaimImportFeedback("会话已过期，请重新登录");
        return;
      }
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message ?? "导入名单失败");
      }
      setClaimImportFeedback(`名单导入完成：成功 ${data.summary?.success ?? 0}/${data.summary?.total ?? 0}`);
      setClaimImportFailures(data.failures ?? []);
      await loadClaimants(1, claimantSearchRef.current, claimantFilterRef.current);
    } catch (err) {
      setClaimImportFeedback((err as Error).message ?? "导入失败");
      setClaimImportFailures([]);
    } finally {
      setClaimImporting(false);
      event.target.value = "";
    }
  };

  const handleClaimantCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isVerified) {
      setClaimantFormFeedback({ message: "请先完成管理员验证", tone: "error" });
      return;
    }
    const payload = {
      studentName: claimantForm.studentName.trim(),
      studentNumber: claimantForm.studentNumber.trim(),
      origin: claimantForm.origin.trim() || undefined,
    };
    if (!payload.studentName || !payload.studentNumber) {
      setClaimantFormFeedback({ message: "请填写姓名和学号/工号", tone: "error" });
      return;
    }
    setAddingClaimant(true);
    setClaimantFormFeedback(null);
    try {
      const response = await fetch("/api/admin/claimants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({}));
      if (response.status === 401) {
        handleUnauthorized();
        setClaimantFormFeedback({ message: "会话已过期，请重新登录", tone: "error" });
        return;
      }
      if (!response.ok) {
        throw new Error(body.message ?? "新增失败");
      }
      setClaimantFormFeedback({ message: "已加入待领票名单", tone: "success" });
      setClaimantForm({ studentName: "", studentNumber: "", origin: "" });
      await loadClaimants(1, claimantSearchRef.current, claimantFilterRef.current);
    } catch (err) {
      setClaimantFormFeedback({ message: (err as Error).message ?? "新增失败", tone: "error" });
    } finally {
      setAddingClaimant(false);
    }
  };

  const handleClaimantDelete = useCallback(
    async (claimantId: string) => {
      if (!isVerified) {
        setNotice({ tone: "error", message: "请先完成管理员验证" });
        return;
      }
      if (!window.confirm("确定要从待领票名单中移除该同学？")) {
        return;
      }
      try {
        const response = await fetch("/api/admin/claimants", {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({ ids: [claimantId] }),
        });
        if (response.status === 401) {
          handleUnauthorized();
          setNotice({ tone: "error", message: "会话已过期，请重新登录" });
          return;
        }
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.message ?? "删除失败");
        }
        await loadClaimants();
      } catch (error) {
        setNotice({ tone: "error", message: (error as Error).message });
      }
    },
    [handleUnauthorized, isVerified, loadClaimants]
  );

  const removeTicket = useCallback(
    async (ticketId: string) => {
      if (!isVerified) {
        setNotice({ tone: "error", message: "请先完成管理员验证" });
        return;
      }
      if (!window.confirm("确认永久删除该门票及其核验记录？此操作不可恢复。")) {
        return;
      }
      try {
        const response = await fetch("/api/admin/delete", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({ ticketId }),
        });
        if (response.status === 401) {
          handleUnauthorized();
          setNotice({ tone: "error", message: "会话已过期，请重新登录" });
          return;
        }
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.message ?? "删除失败");
        }
        await loadTickets(page, search);
      } catch (err) {
        setNotice({ tone: "error", message: (err as Error).message });
      }
    },
    [handleUnauthorized, isVerified, loadTickets, page, search]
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

  const claimantTotalPages = Math.max(Math.ceil(claimantTotalCount / CLAIMANT_PAGE_SIZE), 1);
  const claimantShowingStart = claimantTotalCount === 0 ? 0 : (claimantPage - 1) * CLAIMANT_PAGE_SIZE + 1;
  const claimantShowingEnd = claimantTotalCount === 0 ? 0 : Math.min(claimantPage * CLAIMANT_PAGE_SIZE, claimantTotalCount);
  const claimantPageSummary = claimantTotalCount
    ? `第 ${claimantPage}/${claimantTotalPages} 页 | 显示 ${claimantShowingStart}-${claimantShowingEnd} / ${claimantTotalCount}`
    : "暂无导入名单";
  const claimantCanGoPrev = claimantPage > 1;
  const claimantCanGoNext = claimantPage < claimantTotalPages;

  const handleBulkDelete = useCallback(async () => {
    if (!isVerified) {
      setNotice({ tone: "error", message: "请先完成管理员验证" });
      return;
    }
    if (!hasSelection) {
      return;
    }
    if (!window.confirm(`确认删除 ${selectedIds.length} 张门票？该操作不可恢复。`)) {
      return;
    }
    setDeleting(true);
    try {
      const response = await fetch("/api/admin/bulk-delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({ ticketIds: selectedIds }),
      });
      if (response.status === 401) {
        handleUnauthorized();
        setNotice({ tone: "error", message: "会话已过期，请重新登录" });
        return;
      }
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message ?? "批量删除失败");
      }
      if (data.failures?.length) {
        setNotice({ tone: "error", message: `部分删除失败：${data.failures.length} 条` });
      }
      setSelectedIds([]);
      await loadTickets(page, search);
      await fetchStats();
    } catch (error) {
      setNotice({ tone: "error", message: (error as Error).message });
    } finally {
      setDeleting(false);
    }
  }, [fetchStats, handleUnauthorized, hasSelection, isVerified, loadTickets, page, search, selectedIds]);

  const handleExport = useCallback(async () => {
    if (!isVerified) {
      setNotice({ tone: "error", message: "请先完成管理员验证" });
      return;
    }
    setExporting(true);
    try {
      const response = await fetch("/api/admin/export", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({ search: search.trim() || undefined }),
      });
      if (response.status === 401) {
        handleUnauthorized();
        setNotice({ tone: "error", message: "会话已过期，请重新登录" });
        return;
      }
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
      setNotice({ tone: "error", message: (error as Error).message ?? "导出失败" });
    } finally {
      setExporting(false);
    }
  }, [handleUnauthorized, isVerified, search]);

  const handleLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await verifyToken(tokenInput);
  };

  const logout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } catch (error) {
      console.warn("logout failed", error);
    } finally {
      setTokenInput("");
      setIsVerified(false);
      setTickets([]);
      setSelectedIds([]);
      setClaimants([]);
      setShowClaimantForm(false);
      setClaimantForm({ studentName: "", studentNumber: "", origin: "" });
      setClaimantFormFeedback(null);
      setAddingClaimant(false);
      setStats({ issued: 0, checkedIn: 0, notCheckedIn: 0 });
    }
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
            aria-label="管理员口令"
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
      {notice && (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={`rounded-2xl border px-4 py-3 text-sm ${
            notice.tone === "error"
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {notice.message}
        </div>
      )}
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
        <div>
          <h2 className="text-xl font-semibold text-zinc-900">批量/单人发放</h2>
          <p className="text-sm text-zinc-500">学号/工号为唯一索引，重复导入会自动更新姓名、发放人字段。</p>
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
            className="md:col-span-2 rounded-2xl bg-emerald-500 py-3 text-lg font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
            disabled={issuing}
          >
            {issuing ? "发放中..." : "发放/更新门票"}
          </button>
          {issueFeedback && (
            <p
              role={issueFeedback.tone === "error" ? "alert" : "status"}
              className={`md:col-span-2 text-sm ${issueFeedback.tone === "error" ? "text-red-600" : "text-emerald-700"}`}
            >
              {issueFeedback.message}
            </p>
          )}
        </form>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-dashed border-emerald-200 bg-emerald-50/40 p-4">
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
            {bulkFeedback && (
              <p
                role={bulkFeedback.tone === "error" ? "alert" : "status"}
                className={`mt-3 text-sm ${bulkFeedback.tone === "error" ? "text-red-600" : "text-emerald-700"}`}
              >
                {bulkFeedback.message}
              </p>
            )}
            {!!bulkFailures.length && (
              <ul className="mt-3 space-y-1 text-xs text-red-600">
                {bulkFailures.slice(0, 5).map((failure) => (
                  <li key={`${failure.row}-${failure.reason}`}>第 {failure.row} 行：{failure.reason}</li>
                ))}
                {bulkFailures.length > 5 && <li>其余 {bulkFailures.length - 5} 条错误请检查 Excel 后重试。</li>}
              </ul>
            )}
          </div>
          <div className="rounded-2xl border border-dashed border-amber-200 bg-amber-50/50 p-4">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="text-base font-semibold text-amber-700">导入报名名单（待领票）</h3>
                <p className="text-sm text-amber-600">模板列顺序同左侧，第三列可填写来源/备注。</p>
              </div>
              <label className="inline-flex cursor-pointer items-center rounded-2xl bg-white px-4 py-2 text-sm font-medium text-amber-600 shadow">
                {claimImporting ? "导入中..." : "选择文件"}
                <input
                  ref={claimFileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={handleClaimImport}
                  disabled={claimImporting}
                />
              </label>
            </div>
            {claimImportFeedback && <p className="mt-3 text-sm text-amber-700">{claimImportFeedback}</p>}
            {!!claimImportFailures.length && (
              <ul className="mt-3 space-y-1 text-xs text-red-600">
                {claimImportFailures.slice(0, 5).map((failure) => (
                  <li key={`claim-${failure.row}-${failure.reason}`}>第 {failure.row} 行：{failure.reason}</li>
                ))}
                {claimImportFailures.length > 5 && <li>其余 {claimImportFailures.length - 5} 条错误请修正后重试。</li>}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-amber-100 bg-white/90 p-6 shadow-xl">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-zinc-900">
              {activePanel === "claimants" ? "待领票名单" : "门票总览"}
            </h2>
            <p className="text-sm text-zinc-500">
              {activePanel === "claimants" ? "导入后可查看领票状态，必要时可移除或重新导入。" : "可按姓名或学号/工号模糊搜索。"}
            </p>
          </div>
          <div className="flex w-full max-w-md items-center gap-2 rounded-full border border-zinc-200 p-1 text-sm font-medium text-zinc-500 md:w-auto">
            {(
              [
                { id: "claimants" as const, label: "待领票" },
                { id: "tickets" as const, label: "门票" },
              ]
            ).map((tab) => {
              const active = activePanel === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActivePanel(tab.id)}
                  className={`flex-1 rounded-full px-4 py-1 transition ${
                    active ? "bg-amber-500 text-white shadow" : "text-zinc-600"
                  } md:flex-none`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {activePanel === "claimants" ? (
          <div className="mt-4 space-y-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
                <input
                  className="w-full rounded-2xl border border-zinc-200 px-4 py-2"
                  aria-label="搜索待领票名单（姓名或学号）"
                  placeholder="搜索姓名/学号/工号"
                  value={claimantSearch}
                  onChange={(event) => setClaimantSearch(event.target.value)}
                  onBlur={() => loadClaimants(1, claimantSearch, claimantFilter)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      loadClaimants(1, claimantSearch, claimantFilter);
                    }
                  }}
                />
                <select
                  className="rounded-2xl border border-zinc-200 px-3 py-2 text-sm text-zinc-600"
                  value={claimantFilter}
                  onChange={(event) => {
                    const value = event.target.value as ClaimantFilter;
                    setClaimantFilter(value);
                    loadClaimants(1, claimantSearch, value);
                  }}
                >
                  <option value="all">全部状态</option>
                  <option value="unclaimed">待领取</option>
                  <option value="claimed">已领取</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-2 text-sm text-amber-700">
                <span className="inline-flex items-center justify-center rounded-full bg-amber-50 px-3 py-1 text-amber-700">
                  共 {claimantTotals.total}
                </span>
                <span className="inline-flex items-center justify-center rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">
                  已领取 {claimantTotals.claimed}
                </span>
                <span className="inline-flex items-center justify-center rounded-full bg-rose-50 px-3 py-1 text-rose-600">
                  待领取 {claimantTotals.unclaimed}
                </span>
                <button
                  type="button"
                  onClick={() => setShowClaimantForm((prev) => !prev)}
                  className="rounded-2xl border border-amber-200 px-4 py-2 text-sm text-amber-700"
                >
                  {showClaimantForm ? "收起表单" : "单人添加"}
                </button>
                <button
                  type="button"
                  onClick={() => loadClaimants()}
                  className="rounded-2xl border border-amber-200 px-4 py-2 text-sm text-amber-700"
                >
                  刷新名单
                </button>
              </div>
            </div>
            {showClaimantForm && (
              <form
                className="rounded-2xl border border-amber-100 bg-amber-50/60 p-4"
                onSubmit={handleClaimantCreate}
              >
                <div className="grid gap-3 md:grid-cols-3">
                  <label className="text-sm text-zinc-600">
                    <span>姓名</span>
                    <input
                      className="mt-1 w-full rounded-2xl border border-amber-200 px-4 py-2"
                      value={claimantForm.studentName}
                      onChange={(event) => setClaimantForm((prev) => ({ ...prev, studentName: event.target.value }))}
                    />
                  </label>
                  <label className="text-sm text-zinc-600">
                    <span>学号/工号</span>
                    <input
                      className="mt-1 w-full rounded-2xl border border-amber-200 px-4 py-2"
                      value={claimantForm.studentNumber}
                      onChange={(event) => setClaimantForm((prev) => ({ ...prev, studentNumber: event.target.value }))}
                    />
                  </label>
                  <label className="text-sm text-zinc-600">
                    <span>来源/备注</span>
                    <input
                      className="mt-1 w-full rounded-2xl border border-amber-200 px-4 py-2"
                      value={claimantForm.origin}
                      onChange={(event) => setClaimantForm((prev) => ({ ...prev, origin: event.target.value }))}
                    />
                  </label>
                </div>
                <div className="mt-3 flex flex-col gap-3 md:flex-row md:items-center md:gap-4 md:justify-between">
                  {claimantFormFeedback && (
                    <p
                      className={`text-sm md:flex-1 md:min-w-0 ${
                        claimantFormFeedback.tone === "success" ? "text-emerald-600" : "text-red-500"
                      }`}
                    >
                      {claimantFormFeedback.message}
                    </p>
                  )}
                  <div className="flex gap-2 md:ml-auto md:self-center">
                    <button
                      type="button"
                      className="rounded-2xl border border-amber-200 px-4 py-2 text-sm text-amber-700"
                      onClick={() => {
                        setClaimantForm({ studentName: "", studentNumber: "", origin: "" });
                        setClaimantFormFeedback(null);
                      }}
                    >
                      清空
                    </button>
                    <button
                      type="submit"
                      className="rounded-2xl bg-amber-500 px-5 py-2 text-sm font-semibold text-white shadow-amber-500/30 disabled:opacity-60"
                      disabled={addingClaimant}
                    >
                      {addingClaimant ? "提交中..." : "加入待领票"}
                    </button>
                  </div>
                </div>
              </form>
            )}
            {claimantError && <p className="text-sm text-red-500">{claimantError}</p>}

            <div className="hidden overflow-x-auto rounded-2xl border border-amber-50 lg:block">
              <table className="min-w-full text-left text-sm">
                <thead>
                  <tr className="text-zinc-500">
                    <th className="py-2 px-4">姓名</th>
                    <th className="py-2 px-4">学号/工号</th>
                    <th className="py-2 px-4">来源/备注</th>
                    <th className="py-2 px-4">导入时间</th>
                    <th className="py-2 px-4">状态</th>
                    <th className="py-2 px-4">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {claimants.map((entry) => {
                    const claimed = Boolean(entry.claimedAt);
                    return (
                      <tr key={entry.id} className="border-t border-amber-50">
                        <td className="px-4 py-3 font-medium text-zinc-800">{entry.studentName}</td>
                        <td className="px-4 py-3 text-zinc-600">{entry.studentNumber}</td>
                        <td className="px-4 py-3 text-zinc-600">{entry.origin ?? "-"}</td>
                        <td className="px-4 py-3 text-zinc-500">{formatDate(entry.importedAt)}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${
                              claimed ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
                            }`}
                          >
                            {claimed ? `已领取${entry.claimedAt ? ` · ${formatDate(entry.claimedAt)}` : ""}` : "待领取"}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            className="rounded-full border border-zinc-200 px-3 py-1 text-xs text-zinc-600"
                            onClick={() => handleClaimantDelete(entry.id)}
                          >
                            移除
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {!claimantLoading && claimants.length === 0 && (
                    <tr>
                      <td className="py-6 text-center text-zinc-500" colSpan={6}>
                        暂无导入记录
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 lg:hidden">
              {claimants.map((entry) => {
                const claimed = Boolean(entry.claimedAt);
                return (
                  <div key={entry.id} className="rounded-2xl border border-amber-100 bg-white/80 p-4 shadow-sm">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-base font-semibold text-zinc-900">{entry.studentName}</p>
                        <p className="text-sm text-zinc-500">{entry.studentNumber}</p>
                      </div>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          claimed ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
                        }`}
                      >
                        {claimed ? "已领取" : "待领取"}
                      </span>
                    </div>
                    <dl className="mt-3 space-y-1 text-sm text-zinc-600">
                      <div className="flex justify-between">
                        <dt className="text-zinc-400">来源/备注</dt>
                        <dd>{entry.origin ?? "-"}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-zinc-400">导入时间</dt>
                        <dd>{formatDate(entry.importedAt)}</dd>
                      </div>
                      {entry.claimedAt && (
                        <div className="flex justify-between">
                          <dt className="text-zinc-400">领取于</dt>
                          <dd>{formatDate(entry.claimedAt)}</dd>
                        </div>
                      )}
                    </dl>
                    <button
                      className="mt-3 w-full rounded-2xl border border-zinc-200 py-2 text-sm text-zinc-600"
                      onClick={() => handleClaimantDelete(entry.id)}
                    >
                      移除
                    </button>
                  </div>
                );
              })}
              {!claimantLoading && claimants.length === 0 && (
                <p className="rounded-2xl border border-dashed border-amber-200 py-6 text-center text-sm text-zinc-500">暂无导入记录</p>
              )}
            </div>

            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <p className="text-sm text-zinc-500">{claimantPageSummary}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rounded-2xl border border-zinc-200 px-4 py-2 text-sm text-zinc-600 disabled:opacity-40"
                  disabled={!claimantCanGoPrev || claimantLoading}
                  onClick={() => loadClaimants(claimantPage - 1)}
                >
                  上一页
                </button>
                <button
                  type="button"
                  className="rounded-2xl border border-zinc-200 px-4 py-2 text-sm text-zinc-600 disabled:opacity-40"
                  disabled={!claimantCanGoNext || claimantLoading}
                  onClick={() => loadClaimants(claimantPage + 1)}
                >
                  下一页
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <input
                className="rounded-2xl border border-zinc-200 px-4 py-2"
                aria-label="搜索门票（姓名或学号）"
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
                  disabled={!hasSelection || deleting}
                >
                  {deleting ? "删除中..." : "批量删除"}
                </button>
                <button
                  type="button"
                  className="rounded-2xl border border-emerald-200 px-4 py-2 text-sm text-emerald-600 disabled:opacity-40"
                  onClick={async () => {
                    await loadTickets(page, search);
                    await fetchStats();
                  }}
                  disabled={loadingTickets}
                >
                  刷新列表
                </button>
              </div>
            </div>
            {error && <p className="text-sm text-red-500">{error}</p>}
            <div className="hidden overflow-x-auto rounded-2xl border border-zinc-100 md:block">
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
            <div className="space-y-3 md:hidden">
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

            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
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
          </div>
        )}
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
