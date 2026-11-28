"use client";

import React, { useState, useEffect } from "react";
import {
  ClipboardList,
  Search,
  User,
  Shield,
  Clock,
  Globe,
  Loader2,
  AlertCircle,
  FileCode,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  fetchAdminAuditLogs,
  AdminAuditLogData,
} from "@/lib/admin-api";
import { AdminPagination } from "@/components/admin/AdminPagination";

const ACTIONS_FILTER = [
  { id: "ALL", label: "Tất cả hành động" },
  { id: "ADMIN_USER_STATUS_UPDATED", label: "Khóa / Mở khóa người dùng" },
  { id: "UPDATE_USER_ROLES", label: "Cập nhật phân quyền (Roles)" },
  { id: "FORCE_LOGOUT_USER", label: "Thu hồi phiên đăng nhập" },
  { id: "ADMIN_JOB_STATUS_UPDATED", label: "Duyệt / Từ chối tin việc làm" },
  { id: "ADMIN_JOB_DELETED", label: "Xóa tin việc làm" },
];

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AdminAuditLogData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  // Filters & Search
  const [actionFilter, setActionFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [totalPages, setTotalPages] = useState(1);
  const [totalLogs, setTotalLogs] = useState(0);

  // Selected Log for JSON view
  const [inspectLog, setInspectLog] = useState<AdminAuditLogData | null>(null);

  const getAuthToken = async () => {
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? "";
  };

  const loadAuditLogs = async (page = currentPage, limit = pageSize) => {
    setIsLoading(true);
    setErrorMsg("");
    try {
      const token = await getAuthToken();
      if (!token) throw new Error("Phiên đăng nhập quản trị đã hết hạn");

      const res = await fetchAdminAuditLogs(
        token,
        actionFilter,
        searchQuery,
        page,
        limit
      );
      setLogs(res.data);
      if (res.meta) {
        setTotalPages(res.meta.totalPages);
        setTotalLogs(res.meta.total);
      }
    } catch (err: unknown) {
      console.error("[AdminAuditLogs] Error loading logs:", err);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Không thể nạp nhật ký kiểm toán từ CSDL"
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setCurrentPage(1);
    const timeoutId = window.setTimeout(() => {
      void loadAuditLogs(1, pageSize);
    }, 0);
    return () => window.clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionFilter, searchQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchQuery(searchInput.trim());
  };

  const getActionBadge = (action: string) => {
    let color = "bg-slate-100 text-slate-700 border-slate-200";
    if (action.includes("DELETE") || action.includes("LOGOUT")) {
      color = "bg-rose-50 text-rose-700 border-rose-200";
    } else if (action.includes("STATUS") || action.includes("UPDATE")) {
      color = "bg-amber-50 text-amber-800 border-amber-200";
    } else if (action.includes("CREATE") || action.includes("VERIFIED")) {
      color = "bg-emerald-50 text-emerald-700 border-emerald-200";
    }

    return (
      <span className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold border inline-block ${color}`}>
        {action}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#1F2937] tracking-tight">
            Nhật Ký Kiểm Toán Toàn Hệ Thống (Audit Logs Trail)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Lưu vết và giám sát mọi hành động thay đổi dữ liệu, cấp quyền, duyệt tin và khóa tài khoản
          </p>
        </div>

        {/* Action Dropdown Filter */}
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-3.5 py-2 text-xs font-semibold bg-white border border-[#E2E8F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 text-[#1F2937]"
        >
          {ACTIONS_FILTER.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </div>

      {/* Notifications */}
      {errorMsg && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg("")} className="text-rose-400 hover:text-rose-700">
            ×
          </button>
        </div>
      )}

      {/* Main Container */}
      <div className="bg-white rounded-2xl border border-blue-100 p-6 shadow-xs space-y-6">
        {/* Search */}
        <form onSubmit={handleSearchSubmit} className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm theo Mã hành động, Tên thực thể (User, JobPosting...), hoặc Địa chỉ IP..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-[#E2E8F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] text-[#1F2937]"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 bg-[#2563EB] text-white font-bold text-xs rounded-xl hover:bg-[#1D4ED8] transition-all shadow-xs"
          >
            Tìm Kiếm
          </button>
        </form>

        {/* Logs Table */}
        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center bg-white rounded-xl">
            <Loader2 className="w-8 h-8 animate-spin text-[#2563EB] mb-3" />
            <p className="text-xs font-semibold text-slate-500">
              Đang tải danh sách nhật ký kiểm toán từ CSDL...
            </p>
          </div>
        ) : logs.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-500 italic bg-slate-50 rounded-xl border border-dashed border-[#E2E8F0]">
            Không tìm thấy nhật ký thao tác nào phù hợp với bộ lọc hiện tại.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-slate-500 text-xs uppercase font-bold">
                  <th className="pb-3 px-3">Thời Điểm</th>
                  <th className="pb-3 px-3">Người Thao Tác</th>
                  <th className="pb-3 px-3">Hành Động (Action)</th>
                  <th className="pb-3 px-3">Thực Thể Liên Quan</th>
                  <th className="pb-3 px-3">Địa Chỉ IP</th>
                  <th className="pb-3 px-3 text-right">Chi Tiết Payload</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                    {/* Timestamp */}
                    <td className="py-3.5 px-3 text-xs text-slate-600 font-mono whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString("vi-VN", { timeZone: 'Asia/Ho_Chi_Minh' })}
                    </td>

                    {/* Actor */}
                    <td className="py-3.5 px-3">
                      {log.user ? (
                        <div>
                          <p className="font-bold text-[#1F2937] text-xs">
                            {log.user.fullName}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {log.user.email}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400 italic">Hệ thống (System)</span>
                      )}
                    </td>

                    {/* Action */}
                    <td className="py-3.5 px-3">{getActionBadge(log.action)}</td>

                    {/* Entity */}
                    <td className="py-3.5 px-3 text-xs">
                      <span className="font-semibold text-[#1F2937]">{log.entityName}</span>
                      {log.entityId && (
                        <span className="block text-[11px] text-slate-400 font-mono mt-0.5">
                          ID: {log.entityId.slice(0, 12)}...
                        </span>
                      )}
                    </td>

                    {/* IP Address */}
                    <td className="py-3.5 px-3 text-xs font-mono text-slate-500">
                      {log.ipAddress || "Internal"}
                    </td>

                    {/* Details Payload */}
                    <td className="py-3.5 px-3 text-right">
                      {(log.oldValues || log.newValues) ? (
                        <button
                          onClick={() => setInspectLog(log)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition"
                          title="Xem thay đổi"
                        >
                          <FileCode className="w-3.5 h-3.5 text-[#2563EB]" /> So sánh JSON
                        </button>
                      ) : (
                        <span className="text-xs text-slate-300">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {!isLoading && logs.length > 0 && (
          <AdminPagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalLogs}
            pageSize={pageSize}
            onPageChange={(p) => {
              setCurrentPage(p);
              void loadAuditLogs(p, pageSize);
            }}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setCurrentPage(1);
              void loadAuditLogs(1, s);
            }}
          />
        )}
      </div>

      {/* JSON Inspector Modal */}
      {inspectLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden border border-[#E2E8F0] my-8 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-slate-50">
              <div className="flex items-center gap-2">
                <FileCode className="w-5 h-5 text-[#2563EB]" />
                <h2 className="text-base font-bold text-[#1F2937]">
                  Chi Tiết Thay Đổi (Audit Payload)
                </h2>
              </div>
              <button
                onClick={() => setInspectLog(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                ×
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto font-mono text-xs">
              <div>
                <span className="font-bold text-slate-500 block mb-1">Dữ liệu trước thay đổi (oldValues):</span>
                <pre className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-700 overflow-x-auto">
                  {JSON.stringify(inspectLog.oldValues, null, 2) || "null"}
                </pre>
              </div>

              <div>
                <span className="font-bold text-slate-500 block mb-1">Dữ liệu mới sau thay đổi (newValues):</span>
                <pre className="bg-[#EFF6FF] border border-blue-200 rounded-xl p-3 text-[#1F2937] overflow-x-auto font-bold">
                  {JSON.stringify(inspectLog.newValues, null, 2) || "null"}
                </pre>
              </div>
            </div>

            <div className="px-6 py-3 border-t border-[#E2E8F0] bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setInspectLog(null)}
                className="px-4 py-1.5 text-xs font-bold text-slate-700 bg-white border border-[#E2E8F0] hover:bg-slate-100 rounded-lg transition"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
