"use client";

import React, { useState, useEffect } from "react";
import {
  Search,
  ShieldAlert,
  Lock,
  Unlock,
  Trash2,
  Building2,
  Mail,
  UserCheck,
  UserX,
  Loader2,
  Check,
  AlertCircle,
  KeyRound,
  Shield,
  X,
  LogOut,
  Download,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  fetchAdminUsers,
  updateAdminUserStatus,
  deleteAdminUser,
  updateAdminUserRoles,
  forceLogoutAdminUser,
  AdminUserData,
} from "@/lib/admin-api";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { exportToCsv } from "@/lib/export-csv";

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Role Management Modal
  const [selectedUserForRoles, setSelectedUserForRoles] = useState<AdminUserData | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);

  // Delete Confirm Modal
  const [deleteTargetUser, setDeleteTargetUser] = useState<{ id: string; fullName: string } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRoleFilter, setSelectedRoleFilter] = useState("ALL");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState("ALL");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [totalUsers, setTotalUsers] = useState(0);

  const getAuthToken = async () => {
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? "";
  };

  const loadUsersData = async (page = currentPage, limit = pageSize) => {
    setIsLoading(true);
    setErrorMsg("");
    try {
      const token = await getAuthToken();
      if (!token) throw new Error("Phiên đăng nhập quản trị đã hết hạn");
      const res = await fetchAdminUsers(
        token,
        selectedRoleFilter,
        selectedStatusFilter,
        searchQuery,
        page,
        limit
      );
      setUsers(res.data);
      if (res.meta) {
        setTotalPages(res.meta.totalPages);
        setTotalUsers(res.meta.total);
      }
    } catch (err: unknown) {
      console.error("[AdminUsers] Error loading users:", err);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Không thể nạp danh sách người dùng từ cơ sở dữ liệu"
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setCurrentPage(1);
    const timeoutId = window.setTimeout(() => {
      void loadUsersData(1, pageSize);
    }, 0);
    return () => window.clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoleFilter, selectedStatusFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCurrentPage(1);
    void loadUsersData(1, pageSize);
  };

  const handleStatusChange = async (
    userId: string,
    fullName: string,
    newStatus: string
  ) => {
    setIsSubmitting(true);
    setErrorMsg("");
    try {
      const token = await getAuthToken();
      await updateAdminUserStatus(token, userId, newStatus);
      const actionLabel =
        newStatus === "ACTIVE"
          ? "Kích hoạt tài khoản"
          : newStatus === "SUSPENDED"
          ? "Tạm khóa tài khoản"
          : "Khóa vĩnh viễn";
      setSuccessMsg(`Đã ${actionLabel} cho người dùng "${fullName}"!`);
      await loadUsersData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Cập nhật thất bại");
    } finally {
      setIsSubmitting(false);
    }
  };

  const executeDeleteUser = async () => {
    if (!deleteTargetUser) return;
    setIsSubmitting(true);
    setErrorMsg("");
    try {
      const token = await getAuthToken();
      await deleteAdminUser(token, deleteTargetUser.id);
      setSuccessMsg(`Đã xóa tài khoản "${deleteTargetUser.fullName}" thành công!`);
      setDeleteTargetUser(null);
      await loadUsersData();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Xóa tài khoản thất bại");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveRoles = async () => {
    if (!selectedUserForRoles) return;
    if (selectedRoles.length === 0) {
      setErrorMsg("Người dùng phải có ít nhất một vai trò!");
      return;
    }
    setIsSubmitting(true);
    setErrorMsg("");
    try {
      const token = await getAuthToken();
      await updateAdminUserRoles(token, selectedUserForRoles.id, selectedRoles);
      setSuccessMsg(`Đã cập nhật vai trò cho người dùng "${selectedUserForRoles.fullName}"!`);
      setSelectedUserForRoles(null);
      await loadUsersData(currentPage, pageSize);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Cập nhật vai trò thất bại");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForceLogout = async () => {
    if (!selectedUserForRoles) return;
    setIsSubmitting(true);
    setErrorMsg("");
    try {
      const token = await getAuthToken();
      await forceLogoutAdminUser(token, selectedUserForRoles.id);
      setSuccessMsg(`Đã thu hồi phiên và xóa cache vai trò cho "${selectedUserForRoles.fullName}"!`);
      setSelectedUserForRoles(null);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Thu hồi phiên thất bại");
    } finally {
      setIsSubmitting(false);
    }
  };

  const getRoleBadge = (roleCode: string) => {
    switch (roleCode) {
      case "ADMIN":
        return (
          <span
            key={roleCode}
            className="text-[10px] font-bold bg-purple-100 text-purple-700 border border-purple-200 px-2 py-0.5 rounded-md"
          >
            Quản trị viên (ADMIN)
          </span>
        );
      case "RECRUITER":
        return (
          <span
            key={roleCode}
            className="text-[10px] font-bold bg-blue-100 text-[#2563EB] border border-blue-200 px-2 py-0.5 rounded-md"
          >
            Nhà tuyển dụng (RECRUITER)
          </span>
        );
      case "CANDIDATE":
        return (
          <span
            key={roleCode}
            className="text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md"
          >
            Ứng viên (CANDIDATE)
          </span>
        );
      default:
        return (
          <span
            key={roleCode}
            className="text-[10px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md"
          >
            {roleCode}
          </span>
        );
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "ACTIVE":
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-lg">
            <UserCheck className="w-3.5 h-3.5" /> Hoạt Động
          </span>
        );
      case "SUSPENDED":
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-1 rounded-lg">
            <ShieldAlert className="w-3.5 h-3.5" /> Tạm Khóa
          </span>
        );
      case "LOCKED":
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-1 rounded-lg">
            <UserX className="w-3.5 h-3.5" /> Bị Báo Cáo / Khóa
          </span>
        );
      default:
        return (
          <span className="text-xs font-bold bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#1F2937] tracking-tight">
            Quản Lý Tài Khoản Người Dùng (Users Management)
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Quản lý thông tin tài khoản Ứng viên, Nhà tuyển dụng và phân quyền Admin từ PostgreSQL
          </p>
        </div>

        {/* Role Filter Tabs */}
        <div className="flex bg-[#E2E8F0] p-1 rounded-xl text-xs font-medium self-start sm:self-auto overflow-x-auto">
          {[
            { id: "ALL", label: "Tất cả vai trò" },
            { id: "CANDIDATE", label: "Ứng viên" },
            { id: "RECRUITER", label: "Nhà tuyển dụng" },
            { id: "ADMIN", label: "Admin" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSelectedRoleFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg whitespace-nowrap transition-all ${
                selectedRoleFilter === tab.id
                  ? "bg-white text-[#2563EB] font-bold shadow-sm"
                  : "text-[#64748B]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Notifications */}
      {errorMsg && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
          <button
            onClick={() => setErrorMsg("")}
            className="text-rose-400 hover:text-rose-700"
          >
            <UserX className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
          <button
            onClick={() => setSuccessMsg("")}
            className="text-emerald-400 hover:text-emerald-700"
          >
            <UserCheck className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Table Container */}
      <div className="bg-white rounded-2xl border border-blue-100 p-6 shadow-sm space-y-6">
        {/* Controls: Search & Status dropdown */}
        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-col sm:flex-row items-center gap-3"
        >
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm theo Email, Họ tên hoặc Số điện thoại..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-[#E2E8F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] text-[#1F2937]"
            />
          </div>

          <select
            value={selectedStatusFilter}
            onChange={(e) => setSelectedStatusFilter(e.target.value)}
            className="w-full sm:w-56 px-3 py-2.5 text-sm bg-slate-50 border border-[#E2E8F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 text-[#1F2937] font-medium"
          >
            <option value="ALL">Tất cả Trạng thái</option>
            <option value="ACTIVE">Đang Hoạt Động</option>
            <option value="SUSPENDED">Tạm Khóa</option>
            <option value="LOCKED">Bị Khóa / Báo Cáo</option>
          </select>

          <button
            type="submit"
            className="w-full sm:w-auto px-5 py-2.5 bg-[#2563EB] text-white font-bold text-xs rounded-xl hover:bg-[#1D4ED8] transition-all shadow-sm"
          >
            Tìm Kiếm
          </button>

          <button
            type="button"
            onClick={() =>
              exportToCsv("Danh_sach_nguoi_dung", users, [
                { header: "ID", accessor: (u) => u.id },
                { header: "Họ và tên", accessor: (u) => u.fullName },
                { header: "Email", accessor: (u) => u.email },
                { header: "Vai trò", accessor: (u) => u.roles?.join("; ") || "CANDIDATE" },
                { header: "Công ty", accessor: (u) => u.companyName || "" },
                { header: "Trạng thái", accessor: (u) => u.status },
                { header: "Ngày tạo", accessor: (u) => new Date(u.createdAt).toLocaleDateString("vi-VN", { timeZone: 'Asia/Ho_Chi_Minh' }) },
              ])
            }
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white border border-[#E2E8F0] hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl transition shadow-xs"
            title="Xuất danh sách ra file CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#2563EB]" /> Xuất CSV
          </button>
        </form>

        {/* Users Table */}
        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center bg-white rounded-xl border border-blue-100">
            <Loader2 className="w-8 h-8 animate-spin text-[#2563EB] mb-3" />
            <p className="text-xs font-semibold text-[#64748B]">
              Đang kết nối CSDL PostgreSQL và tải danh sách người dùng...
            </p>
          </div>
        ) : users.length === 0 ? (
          <div className="py-16 text-center text-xs text-[#64748B] italic bg-slate-50 rounded-xl border border-dashed border-[#E2E8F0]">
            Không tìm thấy tài khoản người dùng nào phù hợp với bộ lọc.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[#64748B] text-xs uppercase font-bold">
                  <th className="pb-3 px-3">Người Dùng</th>
                  <th className="pb-3 px-3">Vai Trò (Role)</th>
                  <th className="pb-3 px-3">Công Ty / Đơn Vị</th>
                  <th className="pb-3 px-3">Trạng Thái</th>
                  <th className="pb-3 px-3">Ngày Tạo</th>
                  <th className="pb-3 px-3 text-right">Thao Tác Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {users.map((user) => (
                  <tr
                    key={user.id}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    {/* User info */}
                    <td className="py-4 px-3">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-[#EFF6FF] border border-blue-200 text-[#2563EB] font-bold text-xs flex items-center justify-center uppercase shrink-0">
                          {user.fullName ? user.fullName.charAt(0) : "U"}
                        </div>
                        <div>
                          <p className="font-bold text-[#1F2937] text-sm">
                            {user.fullName || "Chưa đặt tên"}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-[#64748B]">
                            <span className="flex items-center gap-1 font-mono">
                              <Mail className="w-3 h-3 text-slate-400" />{" "}
                              {user.email}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Roles */}
                    <td className="py-4 px-3">
                      <div className="flex flex-wrap gap-1">
                        {user.roles && user.roles.length > 0
                          ? user.roles.map((r) => getRoleBadge(r))
                          : getRoleBadge("CANDIDATE")}
                      </div>
                    </td>

                    {/* Company */}
                    <td className="py-4 px-3">
                      {user.companyName ? (
                        <span className="inline-flex items-center gap-1 text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md font-semibold">
                          <Building2 className="w-3.5 h-3.5 text-[#2563EB]" />{" "}
                          {user.companyName}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400 italic">
                          Tài khoản cá nhân
                        </span>
                      )}
                    </td>

                    {/* Status */}
                    <td className="py-4 px-3">{getStatusBadge(user.status)}</td>

                    {/* Date */}
                    <td className="py-4 px-3 text-xs text-[#64748B] font-mono">
                      {new Date(user.createdAt).toLocaleDateString("vi-VN", { timeZone: 'Asia/Ho_Chi_Minh' })}
                    </td>

                    {/* Actions */}
                    <td className="py-4 px-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {user.status === "ACTIVE" ? (
                          <button
                            onClick={() =>
                              handleStatusChange(
                                user.id,
                                user.fullName,
                                "SUSPENDED"
                              )
                            }
                            disabled={isSubmitting}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-700 text-xs font-semibold rounded-lg transition-all shadow-xs"
                            title="Khóa tạm thời"
                          >
                            <Lock className="w-3.5 h-3.5 text-amber-600" />
                            Tạm Khóa
                          </button>
                        ) : (
                          <button
                            onClick={() =>
                              handleStatusChange(
                                user.id,
                                user.fullName,
                                "ACTIVE"
                              )
                            }
                            disabled={isSubmitting}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold rounded-lg transition-all shadow-xs"
                            title="Mở khóa tài khoản"
                          >
                            <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                            Mở Khóa
                          </button>
                        )}

                        <button
                          onClick={() => {
                            setSelectedUserForRoles(user);
                            setSelectedRoles(
                              user.roles && user.roles.length > 0
                                ? user.roles
                                : ["CANDIDATE"]
                            );
                          }}
                          className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-all"
                          title="Phân quyền & Thu hồi phiên"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>

                        <button
                          onClick={() =>
                            setDeleteTargetUser({ id: user.id, fullName: user.fullName })
                          }
                          disabled={isSubmitting}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-all"
                          title="Xóa vĩnh viễn"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && users.length > 0 && (
          <AdminPagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalUsers}
            pageSize={pageSize}
            onPageChange={(p) => {
              setCurrentPage(p);
              void loadUsersData(p, pageSize);
            }}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setCurrentPage(1);
              void loadUsersData(1, s);
            }}
          />
        )}
      </div>

      {/* Role Management & Force Logout Modal */}
      {selectedUserForRoles && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden border border-[#E2E8F0] my-8 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-slate-50">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-[#2563EB]" />
                <h2 className="text-base font-bold text-[#1F2937]">
                  Phân Quyền & Quản Lý Phiên
                </h2>
              </div>
              <button
                onClick={() => setSelectedUserForRoles(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 text-xs">
              <div>
                <p className="font-bold text-sm text-[#1F2937]">
                  {selectedUserForRoles.fullName}
                </p>
                <p className="text-slate-500 font-mono mt-0.5">
                  {selectedUserForRoles.email}
                </p>
              </div>

              <div className="space-y-2 border-t border-slate-100 pt-3">
                <span className="font-bold text-slate-700 block">
                  Chọn các vai trò phân quyền (Roles):
                </span>
                {[
                  { code: "CANDIDATE", label: "Ứng viên (CANDIDATE)", desc: "Tìm việc, nộp hồ sơ, làm bài test AI" },
                  { code: "RECRUITER", label: "Nhà tuyển dụng (RECRUITER)", desc: "Đăng tin tuyển dụng, xem CV, phỏng vấn" },
                  { code: "ADMIN", label: "Quản trị viên (ADMIN)", desc: "Toàn quyền quản trị hệ thống, duyệt tin & user" },
                ].map((r) => {
                  const isChecked = selectedRoles.includes(r.code);
                  return (
                    <label
                      key={r.code}
                      className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        isChecked
                          ? "bg-[#EFF6FF] border-[#2563EB]/40"
                          : "bg-white border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedRoles([...selectedRoles, r.code]);
                          } else {
                            setSelectedRoles(selectedRoles.filter((code) => code !== r.code));
                          }
                        }}
                        className="mt-0.5 text-[#2563EB] rounded focus:ring-[#2563EB]"
                      />
                      <div>
                        <p className="font-bold text-[#1F2937]">{r.label}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{r.desc}</p>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={handleForceLogout}
                  disabled={isSubmitting}
                  className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 rounded-xl font-bold transition"
                >
                  <LogOut className="w-3.5 h-3.5 text-amber-700" /> Thu Hồi Phiên Làm Việc (Force Logout)
                </button>
                <p className="text-[10px] text-slate-400 mt-1 text-center">
                  Buộc đăng xuất tức thì và xóa toàn bộ bộ nhớ đệm phân quyền của người dùng
                </p>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#E2E8F0] bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelectedUserForRoles(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-xl transition"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSaveRoles}
                disabled={isSubmitting}
                className="px-5 py-2 text-xs font-bold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-xl transition shadow-xs flex items-center gap-1.5"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Lưu Phân Quyền
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <AdminConfirmModal
        isOpen={!!deleteTargetUser}
        isDestructive
        title="Xác nhận xóa tài khoản người dùng"
        description={`Bạn có chắc chắn muốn xóa tài khoản "${deleteTargetUser?.fullName}"? Tài khoản sẽ được chuyển sang trạng thái khóa và bảo toàn lịch sử an toàn qua Soft Delete.`}
        confirmText="Xóa vĩnh viễn"
        cancelText="Hủy bỏ"
        isLoading={isSubmitting}
        onConfirm={executeDeleteUser}
        onClose={() => setDeleteTargetUser(null)}
      />
    </div>
  );
}
