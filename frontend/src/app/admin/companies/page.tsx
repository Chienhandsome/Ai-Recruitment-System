"use client";

import React, { useState, useEffect } from "react";
import {
  Building2,
  Search,
  ShieldCheck,
  ShieldAlert,
  XCircle,
  Lock,
  Unlock,
  Trash2,
  ExternalLink,
  Users,
  Eye,
  Loader2,
  AlertCircle,
  Check,
  Download,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  fetchAdminCompanies,
  fetchAdminCompanyDetail,
  updateAdminCompanyStatus,
  deleteAdminCompany,
  AdminCompanyData,
  AdminCompanyDetail,
  CompanyVerificationStatus,
} from "@/lib/admin-api";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { CompanyDetailModal } from "@/components/admin/companies/CompanyDetailModal";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { exportToCsv } from "@/lib/export-csv";

const KYC_TABS = [
  { id: "ALL", label: "Tất cả" },
  { id: "PENDING", label: "Chờ thẩm định" },
  { id: "VERIFIED", label: "Đã xác minh" },
  { id: "REJECTED", label: "Bị từ chối" },
  { id: "SUSPENDED", label: "Tạm khóa" },
];

export default function AdminCompaniesPage() {
  const [companies, setCompanies] = useState<AdminCompanyData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Filters & Search
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCompanies, setTotalCompanies] = useState(0);

  // Detail Modal
  const [selectedCompany, setSelectedCompany] = useState<AdminCompanyDetail | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [authToken, setAuthToken] = useState("");

  // Delete Confirm Modal
  const [deleteTargetCompany, setDeleteTargetCompany] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const getAuthToken = async () => {
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? "";
  };

  const loadCompaniesData = async (page = currentPage, limit = pageSize) => {
    setIsLoading(true);
    setErrorMsg("");
    try {
      const token = await getAuthToken();
      if (!token) throw new Error("Phiên đăng nhập quản trị đã hết hạn");
      setAuthToken(token);

      const res = await fetchAdminCompanies(
        token,
        statusFilter,
        searchQuery,
        page,
        limit
      );
      setCompanies(res.data);
      if (res.meta) {
        setTotalPages(res.meta.totalPages);
        setTotalCompanies(res.meta.total);
      }
    } catch (err: unknown) {
      console.error("[AdminCompanies] Error loading companies:", err);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Không thể nạp danh sách doanh nghiệp từ CSDL"
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setCurrentPage(1);
    const timeoutId = window.setTimeout(() => {
      void loadCompaniesData(1, pageSize);
    }, 0);
    return () => window.clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, searchQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchQuery(searchInput.trim());
  };

  const handleOpenDetail = async (companyId: string) => {
    setIsDetailLoading(true);
    setErrorMsg("");
    try {
      const token = await getAuthToken();
      const detail = await fetchAdminCompanyDetail(token, companyId);
      setSelectedCompany(detail);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Không thể tải chi tiết");
    } finally {
      setIsDetailLoading(false);
    }
  };

  const handleToggleStatus = async (
    id: string,
    currentStatus: CompanyVerificationStatus
  ) => {
    const newStatus: CompanyVerificationStatus =
      currentStatus === "SUSPENDED" ? "VERIFIED" : "SUSPENDED";
    try {
      const token = await getAuthToken();
      await updateAdminCompanyStatus(token, id, newStatus);
      setSuccessMsg(
        newStatus === "SUSPENDED"
          ? "Đã tạm khóa hoạt động của doanh nghiệp."
          : "Đã mở khóa hoạt động doanh nghiệp."
      );
      void loadCompaniesData(currentPage, pageSize);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Cập nhật thất bại");
    }
  };

  const executeDeleteCompany = async () => {
    if (!deleteTargetCompany) return;
    setIsDeleting(true);
    try {
      const token = await getAuthToken();
      await deleteAdminCompany(token, deleteTargetCompany.id);
      setSuccessMsg(`Đã xóa doanh nghiệp "${deleteTargetCompany.name}" thành công.`);
      setDeleteTargetCompany(null);
      void loadCompaniesData(currentPage, pageSize);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Xóa thất bại");
    } finally {
      setIsDeleting(false);
    }
  };

  const getStatusBadge = (status: CompanyVerificationStatus) => {
    switch (status) {
      case "VERIFIED":
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-lg">
            <ShieldCheck className="w-3.5 h-3.5" /> Đã Xác Minh
          </span>
        );
      case "PENDING":
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-1 rounded-lg">
            <ShieldAlert className="w-3.5 h-3.5" /> Chờ Thẩm Định
          </span>
        );
      case "REJECTED":
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-1 rounded-lg">
            <XCircle className="w-3.5 h-3.5" /> Bị Từ Chối
          </span>
        );
      case "SUSPENDED":
        return (
          <span className="inline-flex items-center gap-1 text-xs font-bold bg-slate-100 text-slate-700 border border-slate-300 px-2.5 py-1 rounded-lg">
            <Lock className="w-3.5 h-3.5" /> Tạm Khóa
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
            Quản Lý Doanh Nghiệp & Xác Minh KYC (Companies Management)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Thẩm định mã số thuế, giấy phép kinh doanh và giám sát đội ngũ HR tuyển dụng
          </p>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex bg-[#E2E8F0] p-1 rounded-xl text-xs font-medium self-start sm:self-auto overflow-x-auto">
          {KYC_TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg whitespace-nowrap transition-all ${
                statusFilter === tab.id
                  ? "bg-white text-[#2563EB] font-bold shadow-xs"
                  : "text-slate-600 hover:text-[#1F2937]"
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
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg("")} className="text-rose-400 hover:text-rose-700">
            ×
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg("")} className="text-emerald-400 hover:text-emerald-700">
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
              placeholder="Tìm kiếm theo Tên công ty, Mã số thuế, hoặc Địa chỉ..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-[#E2E8F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] text-[#1F2937]"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 bg-[#2563EB] text-white font-bold text-xs rounded-xl hover:bg-[#1D4ED8] transition-all shadow-xs"
          >
            Tìm Kiếm
          </button>

          <button
            type="button"
            onClick={() =>
              exportToCsv("Danh_sach_doanh_nghiep", companies, [
                { header: "ID", accessor: (c) => c.id },
                { header: "Tên doanh nghiệp", accessor: (c) => c.name },
                { header: "Mã số thuế", accessor: (c) => c.taxCode || "" },
                { header: "Website", accessor: (c) => c.website || "" },
                { header: "Địa chỉ", accessor: (c) => c.address || "" },
                { header: "Số lượng HR", accessor: (c) => c._count.recruiterProfiles },
                { header: "Trạng thái KYC", accessor: (c) => c.status },
                { header: "Ngày đăng ký", accessor: (c) => new Date(c.createdAt).toLocaleDateString("vi-VN", { timeZone: 'Asia/Ho_Chi_Minh' }) },
              ])
            }
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white border border-[#E2E8F0] hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl transition shadow-xs"
            title="Xuất danh sách ra file CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#2563EB]" /> Xuất CSV
          </button>
        </form>

        {/* Companies Table */}
        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center bg-white rounded-xl">
            <Loader2 className="w-8 h-8 animate-spin text-[#2563EB] mb-3" />
            <p className="text-xs font-semibold text-slate-500">
              Đang tải danh sách doanh nghiệp và trạng thái KYC...
            </p>
          </div>
        ) : companies.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-500 italic bg-slate-50 rounded-xl border border-dashed border-[#E2E8F0]">
            Không tìm thấy doanh nghiệp nào phù hợp với bộ lọc hiện tại.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-slate-500 text-xs uppercase font-bold">
                  <th className="pb-3 px-3">Doanh Nghiệp</th>
                  <th className="pb-3 px-3">Mã Số Thuế / GPKD</th>
                  <th className="pb-3 px-3">Đội Ngũ HR</th>
                  <th className="pb-3 px-3">Trạng Thái KYC</th>
                  <th className="pb-3 px-3">Ngày Đăng Ký</th>
                  <th className="pb-3 px-3 text-right">Thao Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {companies.map((company) => (
                  <tr key={company.id} className="hover:bg-slate-50 transition-colors">
                    {/* Company Info */}
                    <td className="py-4 px-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-blue-200 text-[#2563EB] font-bold text-sm flex items-center justify-center uppercase shrink-0 overflow-hidden">
                          {company.logoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={company.logoUrl}
                              alt={company.name}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            company.name.charAt(0)
                          )}
                        </div>
                        <div>
                          <p className="font-bold text-[#1F2937] text-sm">
                            {company.name}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            {company.website ? (
                              <a
                                href={company.website}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hover:text-[#2563EB] flex items-center gap-1"
                              >
                                {company.website.replace(/^https?:\/\//, "")}
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            ) : (
                              <span className="italic text-slate-400">Chưa có web</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Tax Code & License */}
                    <td className="py-4 px-3">
                      <div>
                        {company.taxCode ? (
                          <span className="font-mono font-bold text-xs text-[#1F2937] bg-slate-100 px-2 py-0.5 rounded-md">
                            {company.taxCode}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400 italic">Chưa có MST</span>
                        )}
                        {company.businessLicenseUrl && (
                          <div className="mt-1">
                            <a
                              href={company.businessLicenseUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-semibold text-[#2563EB] hover:underline inline-flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" /> Xem GPKD
                            </a>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* HR Team */}
                    <td className="py-4 px-3">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold bg-blue-50 text-[#2563EB] px-2.5 py-1 rounded-lg">
                        <Users className="w-3.5 h-3.5" /> {company._count.recruiterProfiles} HR
                      </span>
                    </td>

                    {/* KYC Status */}
                    <td className="py-4 px-3">{getStatusBadge(company.status)}</td>

                    {/* Created Date */}
                    <td className="py-4 px-3 text-xs text-slate-500 font-mono">
                      {new Date(company.createdAt).toLocaleDateString("vi-VN", { timeZone: 'Asia/Ho_Chi_Minh' })}
                    </td>

                    {/* Actions */}
                    <td className="py-4 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleOpenDetail(company.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#EFF6FF] text-[#2563EB] hover:bg-blue-100 font-bold text-xs rounded-lg transition"
                          title="Xem chi tiết & Thẩm định KYC"
                        >
                          <Eye className="w-3.5 h-3.5" /> Xem KYC
                        </button>

                        {company.status === "SUSPENDED" ? (
                          <button
                            onClick={() => handleToggleStatus(company.id, company.status)}
                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition"
                            title="Mở khóa doanh nghiệp"
                          >
                            <Unlock className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            onClick={() => handleToggleStatus(company.id, company.status)}
                            className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition"
                            title="Tạm khóa hoạt động"
                          >
                            <Lock className="w-4 h-4" />
                          </button>
                        )}

                        <button
                          onClick={() => setDeleteTargetCompany({ id: company.id, name: company.name })}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition"
                          title="Xóa doanh nghiệp"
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

        {/* Pagination */}
        {!isLoading && companies.length > 0 && (
          <AdminPagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalCompanies}
            pageSize={pageSize}
            onPageChange={(p) => {
              setCurrentPage(p);
              void loadCompaniesData(p, pageSize);
            }}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setCurrentPage(1);
              void loadCompaniesData(1, s);
            }}
          />
        )}
      </div>

      {/* KYC Review Modal */}
      {selectedCompany && (
        <CompanyDetailModal
          company={selectedCompany}
          token={authToken}
          onClose={() => setSelectedCompany(null)}
          onUpdated={() => {
            void loadCompaniesData(currentPage, pageSize);
            setSelectedCompany(null);
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      <AdminConfirmModal
        isOpen={!!deleteTargetCompany}
        isDestructive
        title="Xác nhận xóa doanh nghiệp"
        description={`Bạn có chắc chắn muốn xóa doanh nghiệp "${deleteTargetCompany?.name}"? Dữ liệu tin tuyển dụng và tài khoản liên kết sẽ được lưu trữ an toàn qua Soft Delete.`}
        confirmText="Xóa doanh nghiệp"
        cancelText="Hủy bỏ"
        isLoading={isDeleting}
        onConfirm={executeDeleteCompany}
        onClose={() => setDeleteTargetCompany(null)}
      />
    </div>
  );
}
