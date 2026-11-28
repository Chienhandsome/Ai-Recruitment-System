"use client";

import React, { useState, useEffect } from "react";
import {
  FileText,
  Search,
  BrainCircuit,
  Building2,
  Briefcase,
  User,
  Sparkles,
  Eye,
  Loader2,
  AlertCircle,
  ExternalLink,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  fetchAdminApplications,
  fetchAdminApplicationDetail,
  AdminApplicationData,
  AdminApplicationDetail,
} from "@/lib/admin-api";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { ApplicationAuditModal } from "@/components/admin/applications/ApplicationAuditModal";

const STAGE_TABS = [
  { id: "ALL", label: "Tất cả" },
  { id: "RECEIVED", label: "Mới nhận" },
  { id: "SCREENING", label: "Sàng lọc" },
  { id: "SHORTLISTED", label: "Tiềm năng" },
  { id: "INTERVIEW_SCHEDULED", label: "Phỏng vấn" },
  { id: "OFFERED", label: "Đề nghị việc" },
  { id: "HIRED", label: "Đã tuyển" },
  { id: "REJECTED", label: "Từ chối" },
];

export default function AdminApplicationsPage() {
  const [applications, setApplications] = useState<AdminApplicationData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  // Filters & Search
  const [stageFilter, setStageFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchInput, setSearchInput] = useState("");

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [totalApplications, setTotalApplications] = useState(0);

  // Detail Modal
  const [selectedApplication, setSelectedApplication] =
    useState<AdminApplicationDetail | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  const getAuthToken = async () => {
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? "";
  };

  const loadApplicationsData = async (page = currentPage, limit = pageSize) => {
    setIsLoading(true);
    setErrorMsg("");
    try {
      const token = await getAuthToken();
      if (!token) throw new Error("Phiên đăng nhập quản trị đã hết hạn");

      const res = await fetchAdminApplications(
        token,
        stageFilter,
        searchQuery,
        "",
        page,
        limit
      );
      setApplications(res.data);
      if (res.meta) {
        setTotalPages(res.meta.totalPages);
        setTotalApplications(res.meta.total);
      }
    } catch (err: unknown) {
      console.error("[AdminApplications] Error loading applications:", err);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Không thể nạp danh sách ứng tuyển từ CSDL"
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setCurrentPage(1);
    const timeoutId = window.setTimeout(() => {
      void loadApplicationsData(1, pageSize);
    }, 0);
    return () => window.clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageFilter, searchQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchQuery(searchInput.trim());
  };

  const handleOpenDetail = async (id: string) => {
    setIsDetailLoading(true);
    setErrorMsg("");
    try {
      const token = await getAuthToken();
      const detail = await fetchAdminApplicationDetail(token, id);
      setSelectedApplication(detail);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Không thể tải chi tiết");
    } finally {
      setIsDetailLoading(false);
    }
  };

  const getStageBadge = (stage: string) => {
    const config: Record<string, { label: string; bg: string; text: string }> = {
      RECEIVED: { label: "Mới Nhận", bg: "bg-slate-100", text: "text-slate-700" },
      SCREENING: { label: "Sàng Lọc", bg: "bg-blue-50", text: "text-blue-700" },
      SHORTLISTED: { label: "Tiềm Năng", bg: "bg-indigo-50", text: "text-indigo-700" },
      INTERVIEW_SCHEDULED: { label: "Phỏng Vấn", bg: "bg-purple-50", text: "text-purple-700" },
      INTERVIEWED: { label: "Đã Phỏng Vấn", bg: "bg-purple-50", text: "text-purple-700" },
      OFFERED: { label: "Gửi Offer", bg: "bg-amber-50", text: "text-amber-800" },
      HIRED: { label: "Đã Tuyển", bg: "bg-emerald-50", text: "text-emerald-700" },
      REJECTED: { label: "Từ Chối", bg: "bg-rose-50", text: "text-rose-700" },
      WITHDRAWN: { label: "Rút Đơn", bg: "bg-slate-100", text: "text-slate-500" },
    };
    const c = config[stage] || { label: stage, bg: "bg-slate-100", text: "text-slate-700" };
    return (
      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${c.bg} ${c.text}`}>
        {c.label}
      </span>
    );
  };

  const getAiScoreBadge = (score: number) => {
    let color = "bg-rose-50 text-rose-700 border-rose-200";
    if (score >= 80) color = "bg-emerald-50 text-emerald-700 border-emerald-200";
    else if (score >= 60) color = "bg-blue-50 text-[#2563EB] border-blue-200";
    else if (score >= 40) color = "bg-amber-50 text-amber-700 border-amber-200";

    return (
      <span className={`px-2 py-0.5 rounded-md text-xs font-bold border inline-flex items-center gap-1 ${color}`}>
        <Sparkles className="w-3 h-3" /> {score}%
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#1F2937] tracking-tight">
            Giám Sát Ứng Tuyển & CV (Applications Monitoring)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Theo dõi luồng ứng tuyển, đối soát điểm AI Matching và xem CV gốc khi có khiếu nại
          </p>
        </div>

        {/* Stage Filter Tabs */}
        <div className="flex bg-[#E2E8F0] p-1 rounded-xl text-xs font-medium self-start sm:self-auto overflow-x-auto">
          {STAGE_TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStageFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg whitespace-nowrap transition-all ${
                stageFilter === tab.id
                  ? "bg-white text-[#2563EB] font-bold shadow-xs"
                  : "text-slate-600 hover:text-[#1F2937]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Error notification */}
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
              placeholder="Tìm theo Tên ứng viên, Email, Tiêu đề việc làm, hoặc Mã tin..."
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

        {/* Applications Table */}
        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center bg-white rounded-xl">
            <Loader2 className="w-8 h-8 animate-spin text-[#2563EB] mb-3" />
            <p className="text-xs font-semibold text-slate-500">
              Đang tải danh sách hồ sơ ứng tuyển từ CSDL...
            </p>
          </div>
        ) : applications.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-500 italic bg-slate-50 rounded-xl border border-dashed border-[#E2E8F0]">
            Không tìm thấy hồ sơ ứng tuyển nào phù hợp với bộ lọc.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-slate-500 text-xs uppercase font-bold">
                  <th className="pb-3 px-3">Ứng Viên</th>
                  <th className="pb-3 px-3">Vị Trí & Doanh Nghiệp</th>
                  <th className="pb-3 px-3">Điểm AI Match</th>
                  <th className="pb-3 px-3">Giai Đoạn</th>
                  <th className="pb-3 px-3">Ngày Nộp</th>
                  <th className="pb-3 px-3 text-right">Thao Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {applications.map((app) => {
                  const latestAi = app.aiMatchingResults?.[0];
                  return (
                    <tr key={app.id} className="hover:bg-slate-50 transition-colors">
                      {/* Candidate */}
                      <td className="py-4 px-3">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-[#EFF6FF] border border-blue-200 text-[#2563EB] font-bold text-xs flex items-center justify-center uppercase shrink-0">
                            {app.candidate.user.fullName?.charAt(0) || "C"}
                          </div>
                          <div>
                            <p className="font-bold text-[#1F2937] text-sm">
                              {app.candidate.user.fullName}
                            </p>
                            <p className="text-xs text-slate-500 font-mono">
                              {app.candidate.user.email}
                            </p>
                            {app.candidate.desiredTitle && (
                              <p className="text-[11px] text-[#2563EB] font-medium">
                                {app.candidate.desiredTitle}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Job & Company */}
                      <td className="py-4 px-3">
                        <div>
                          <p className="font-bold text-[#1F2937] text-xs">
                            {app.job.title}
                          </p>
                          <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                            <Building2 className="w-3 h-3 text-slate-400" />
                            <span>
                              {app.job.recruiter?.company?.name || "Công ty chưa cập nhật"}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              ({app.job.jobCode})
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* AI Matching Score */}
                      <td className="py-4 px-3">
                        {latestAi ? (
                          getAiScoreBadge(Number(latestAi.overallScore))
                        ) : (
                          <span className="text-xs text-slate-400 italic">Chưa chấm</span>
                        )}
                      </td>

                      {/* Stage */}
                      <td className="py-4 px-3">{getStageBadge(app.currentStage)}</td>

                      {/* Applied Date */}
                      <td className="py-4 px-3 text-xs text-slate-500 font-mono">
                        {new Date(app.appliedAt).toLocaleDateString("vi-VN", { timeZone: 'Asia/Ho_Chi_Minh' })}
                      </td>

                      {/* Action */}
                      <td className="py-4 px-3 text-right">
                        <button
                          onClick={() => handleOpenDetail(app.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#EFF6FF] text-[#2563EB] hover:bg-blue-100 font-bold text-xs rounded-lg transition"
                          title="Xem chi tiết & Đối soát hồ sơ"
                        >
                          <Eye className="w-3.5 h-3.5" /> Đối Soát CV
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {!isLoading && applications.length > 0 && (
          <AdminPagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalApplications}
            pageSize={pageSize}
            onPageChange={(p) => {
              setCurrentPage(p);
              void loadApplicationsData(p, pageSize);
            }}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setCurrentPage(1);
              void loadApplicationsData(1, s);
            }}
          />
        )}
      </div>

      {/* Application Detail Modal */}
      {selectedApplication && (
        <ApplicationAuditModal
          application={selectedApplication}
          onClose={() => setSelectedApplication(null)}
        />
      )}
    </div>
  );
}
