"use client";

import React, { useState } from "react";
import {
  X,
  Building2,
  FileCheck2,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Globe,
  MapPin,
  ExternalLink,
  Users,
  Check,
  XCircle,
  Briefcase,
  Lock,
  Unlock,
  Loader2,
} from "lucide-react";
import {
  AdminCompanyDetail,
  CompanyVerificationStatus,
  verifyAdminCompany,
  updateAdminCompanyStatus,
} from "@/lib/admin-api";

interface CompanyDetailModalProps {
  company: AdminCompanyDetail;
  token: string;
  onClose: () => void;
  onUpdated: () => void;
}

export function CompanyDetailModal({
  company,
  token,
  onClose,
  onUpdated,
}: CompanyDetailModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectionReason, setRejectionReason] = useState(
    company.rejectionReason || ""
  );
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const handleVerify = async (action: "VERIFIED" | "REJECTED") => {
    if (action === "REJECTED" && !rejectionReason.trim()) {
      setErrorMsg("Vui lòng nhập lý do từ chối xác thực hồ sơ doanh nghiệp.");
      return;
    }
    setIsSubmitting(true);
    setErrorMsg("");
    try {
      await verifyAdminCompany(
        token,
        company.id,
        action,
        action === "REJECTED" ? rejectionReason.trim() : undefined
      );
      setSuccessMsg(
        action === "VERIFIED"
          ? "Đã phê duyệt xác minh doanh nghiệp thành công!"
          : "Đã từ chối xác minh hồ sơ doanh nghiệp."
      );
      setRejectMode(false);
      onUpdated();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Thao tác thất bại");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async (status: CompanyVerificationStatus) => {
    setIsSubmitting(true);
    setErrorMsg("");
    try {
      await updateAdminCompanyStatus(token, company.id, status);
      setSuccessMsg(
        status === "SUSPENDED"
          ? "Đã tạm khóa hoạt động của doanh nghiệp."
          : "Đã kích hoạt hoạt động doanh nghiệp."
      );
      onUpdated();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Thao tác thất bại");
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusBadge = (status: CompanyVerificationStatus) => {
    switch (status) {
      case "VERIFIED":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <ShieldCheck className="w-3.5 h-3.5" /> Đã Xác Minh KYC
          </span>
        );
      case "PENDING":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
            <ShieldAlert className="w-3.5 h-3.5" /> Chờ Thẩm Định KYC
          </span>
        );
      case "REJECTED":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
            <XCircle className="w-3.5 h-3.5" /> Từ Chối Xác Minh
          </span>
        );
      case "SUSPENDED":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-300">
            <Lock className="w-3.5 h-3.5" /> Tạm Khóa Hoạt Động
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl overflow-hidden border border-[#E2E8F0] my-8 animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-blue-200 text-[#2563EB] flex items-center justify-center font-bold">
              {company.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={company.logoUrl}
                  alt={company.name}
                  className="w-full h-full object-contain rounded-xl"
                />
              ) : (
                <Building2 className="w-5 h-5 text-[#2563EB]" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-[#1F2937]">
                {company.name}
              </h2>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-xs text-slate-500 font-mono">
                  {company.code || company.id.slice(0, 8)}
                </span>
                {getStatusBadge(company.status)}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-6 max-h-[calc(85vh-160px)] overflow-y-auto">
          {/* Notifications */}
          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-700 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Legal Profile & KYC */}
          <div className="rounded-xl border border-blue-100 bg-[#EFF6FF]/40 p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#2563EB] flex items-center gap-1.5">
              <FileCheck2 className="w-4 h-4" /> Hồ Sơ Pháp Lý & Thẩm Định Doanh Nghiệp
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-slate-500">Mã số thuế (Tax Code):</span>
                <p className="font-mono font-bold text-[#1F2937] text-sm mt-0.5">
                  {company.taxCode || (
                    <span className="text-amber-600 font-normal italic">
                      Chưa cập nhật mã số thuế
                    </span>
                  )}
                </p>
              </div>

              <div>
                <span className="text-slate-500">Giấy phép ĐKKD / Tài liệu xác thực:</span>
                <div className="mt-0.5">
                  {company.businessLicenseUrl ? (
                    <a
                      href={company.businessLicenseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[#2563EB] font-bold hover:underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Xem Giấy Phép ĐKKD PDF/Ảnh
                    </a>
                  ) : (
                    <span className="text-slate-400 italic">
                      Chưa đính kèm tài liệu pháp lý
                    </span>
                  )}
                </div>
              </div>

              <div>
                <span className="text-slate-500">Website:</span>
                <div className="mt-0.5">
                  {company.website ? (
                    <a
                      href={company.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-slate-700 hover:text-[#2563EB]"
                    >
                      <Globe className="w-3.5 h-3.5 text-slate-400" /> {company.website}
                    </a>
                  ) : (
                    <span className="text-slate-400 italic">Chưa cập nhật</span>
                  )}
                </div>
              </div>

              <div>
                <span className="text-slate-500">Địa chỉ trụ sở:</span>
                <p className="text-slate-700 mt-0.5 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  {company.address || <span className="italic text-slate-400">Chưa cập nhật</span>}
                </p>
              </div>

              {company.verifiedBy && (
                <div className="col-span-full border-t border-blue-200/50 pt-2 flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
                  <span>
                    Người duyệt: <strong>{company.verifiedBy.fullName}</strong> ({company.verifiedBy.email})
                  </span>
                  {company.verifiedAt && (
                    <span>
                      Thời điểm duyệt: <strong>{new Date(company.verifiedAt).toLocaleString("vi-VN", { timeZone: 'Asia/Ho_Chi_Minh' })}</strong>
                    </span>
                  )}
                </div>
              )}

              {company.rejectionReason && (
                <div className="col-span-full bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-rose-800">
                  <span className="font-bold">Lý do từ chối trước đó: </span>
                  {company.rejectionReason}
                </div>
              )}
            </div>
          </div>

          {/* HR Team (Multi-Recruiters) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#1F2937] flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#2563EB]" /> Đội Ngũ Tuyển Dụng (Recruiters Team -{" "}
                {company.recruiterProfiles?.length || 0})
              </h3>
            </div>

            {(!company.recruiterProfiles || company.recruiterProfiles.length === 0) ? (
              <p className="text-xs text-slate-400 italic py-3 text-center border border-dashed rounded-xl">
                Chưa có tài khoản tuyển dụng nào liên kết với doanh nghiệp này.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {company.recruiterProfiles.map((profile) => (
                  <div
                    key={profile.id}
                    className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-slate-100 text-[#2563EB] font-bold flex items-center justify-center uppercase">
                        {profile.user.fullName?.charAt(0) || "R"}
                      </div>
                      <div>
                        <p className="font-bold text-[#1F2937]">
                          {profile.user.fullName}
                        </p>
                        <p className="text-slate-500 font-mono text-[11px]">
                          {profile.user.email} {profile.user.phone && `· ${profile.user.phone}`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 self-end sm:self-auto">
                      <span className="inline-flex items-center gap-1 bg-blue-50 text-[#2563EB] font-bold px-2 py-0.5 rounded-md text-[11px]">
                        <Briefcase className="w-3 h-3" /> {profile._count.jobPostings} tin tuyển dụng
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
                          profile.user.status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {profile.user.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Description */}
          {company.description && (
            <div className="space-y-1 text-xs">
              <span className="font-bold text-slate-600">Giới thiệu tóm tắt:</span>
              <p className="text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200 leading-relaxed">
                {company.description}
              </p>
            </div>
          )}

          {/* Rejection Form Input */}
          {rejectMode && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-3 animate-in fade-in duration-150">
              <label className="block text-xs font-bold text-rose-900">
                Lý do từ chối xác thực hồ sơ KYC:
              </label>
              <textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Ví dụ: Giấy phép đăng ký kinh doanh mờ không rõ số, MST không khớp với tên doanh nghiệp..."
                className="w-full text-xs p-3 rounded-lg border border-rose-200 bg-white focus:outline-none focus:ring-2 focus:ring-rose-500 text-[#1F2937]"
                rows={3}
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectMode(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded-lg transition"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => handleVerify("REJECTED")}
                  disabled={isSubmitting}
                  className="px-4 py-1.5 text-xs font-bold bg-rose-600 text-white rounded-lg hover:bg-rose-700 transition flex items-center gap-1.5"
                >
                  {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Xác nhận Từ Chối
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer Controls */}
        <div className="px-6 py-4 border-t border-[#E2E8F0] bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {company.status === "SUSPENDED" ? (
              <button
                type="button"
                onClick={() => handleStatusChange("VERIFIED")}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 rounded-xl transition"
              >
                <Unlock className="w-3.5 h-3.5 text-emerald-600" /> Kích Hoạt Hoạt Động
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleStatusChange("SUSPENDED")}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-200 rounded-xl transition"
              >
                <Lock className="w-3.5 h-3.5 text-slate-600" /> Tạm Khóa Hoạt Động
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!rejectMode && (
              <button
                type="button"
                onClick={() => setRejectMode(true)}
                disabled={isSubmitting}
                className="px-4 py-2 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-xl transition"
              >
                Từ Chối Xác Minh
              </button>
            )}

            <button
              type="button"
              onClick={() => handleVerify("VERIFIED")}
              disabled={isSubmitting || company.status === "VERIFIED"}
              className="px-5 py-2 text-xs font-bold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-xl shadow-xs transition flex items-center gap-1.5"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <Check className="w-3.5 h-3.5" /> Phê Duyệt Xác Minh (KYC)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
