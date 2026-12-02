"use client";

import React from "react";
import {
  X,
  User,
  Briefcase,
  Building2,
  FileText,
  ExternalLink,
  BrainCircuit,
  Sparkles,
  Calendar,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ScrollText,
} from "lucide-react";
import { AdminApplicationDetail } from "@/lib/admin-api";

interface ApplicationAuditModalProps {
  application: AdminApplicationDetail;
  onClose: () => void;
}

export function ApplicationAuditModal({
  application,
  onClose,
}: ApplicationAuditModalProps) {
  const latestAi = application.aiMatchingResults?.[0];

  const getStageBadge = (stage: string) => {
    const config: Record<string, { label: string; bg: string; text: string; border: string }> = {
      RECEIVED: { label: "Mới Tiếp Nhận", bg: "bg-slate-100", text: "text-slate-700", border: "border-slate-200" },
      SCREENING: { label: "Đang Sàng Lọc", bg: "bg-blue-50", text: "text-blue-700", border: "border-blue-200" },
      SHORTLISTED: { label: "Hồ Sơ Tiềm Năng", bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200" },
      INTERVIEW_SCHEDULED: { label: "Đã Xếp Lịch Phỏng Vấn", bg: "bg-purple-50", text: "text-purple-700", border: "border-purple-200" },
      INTERVIEWED: { label: "Đã Phỏng Vấn", bg: "bg-purple-50", text: "text-purple-700", border: "border-purple-200" },
      OFFERED: { label: "Đã Gửi Offer", bg: "bg-amber-50", text: "text-amber-800", border: "border-amber-200" },
      HIRED: { label: "Tuyển Dụng Thành Công", bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" },
      REJECTED: { label: "Từ Chối", bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200" },
      WITHDRAWN: { label: "Ứng Viên Rút Đơn", bg: "bg-slate-100", text: "text-slate-500", border: "border-slate-200" },
    };
    const c = config[stage] || { label: stage, bg: "bg-slate-100", text: "text-slate-700", border: "border-slate-200" };
    return (
      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${c.bg} ${c.text} ${c.border}`}>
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
      <span className={`px-2.5 py-1 rounded-full text-xs font-bold border inline-flex items-center gap-1 ${color}`}>
        <Sparkles className="w-3 h-3" /> {score}% Phù Hợp
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl overflow-hidden border border-[#E2E8F0] my-8 animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-blue-200 text-[#2563EB] flex items-center justify-center font-bold">
              <User className="w-5 h-5 text-[#2563EB]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[#1F2937]">
                  {application.candidate.user.fullName}
                </h2>
                {getStageBadge(application.currentStage)}
              </div>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                Mã ứng tuyển: {application.id.slice(0, 8)} · Nộp ngày {new Date(application.appliedAt).toLocaleString("vi-VN", { timeZone: 'Asia/Ho_Chi_Minh' })}
              </p>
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
        <div className="p-6 space-y-6 max-h-[calc(85vh-140px)] overflow-y-auto">
          {/* Candidate & Job Summary Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Candidate Box */}
            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-[#2563EB]" /> Thông Tin Ứng Viên
              </h3>
              <p className="text-sm font-bold text-[#1F2937]">
                {application.candidate.user.fullName}
              </p>
              <div className="space-y-1 text-xs text-slate-600">
                <p>Email: <span className="font-mono text-[#1F2937]">{application.candidate.user.email}</span></p>
                {application.candidate.user.phone && (
                  <p>Số điện thoại: <span className="font-mono text-[#1F2937]">{application.candidate.user.phone}</span></p>
                )}
                {application.candidate.desiredTitle && (
                  <p>Vị trí kỳ vọng: <span className="font-semibold text-[#1F2937]">{application.candidate.desiredTitle}</span></p>
                )}
              </div>
            </div>

            {/* Job Posting Box */}
            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5 text-[#2563EB]" /> Vị Trí Tuyển Dụng
              </h3>
              <p className="text-sm font-bold text-[#1F2937]">
                {application.job.title}
              </p>
              <div className="space-y-1 text-xs text-slate-600">
                <p className="flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-slate-400" />
                  Doanh nghiệp:{" "}
                  <strong className="text-[#1F2937]">
                    {application.job.recruiter?.company?.name || "Chưa cập nhật"}
                  </strong>
                </p>
                <p>Mã tin tuyển dụng: <span className="font-mono text-slate-700">{application.job.jobCode}</span></p>
                <p>Địa điểm: <span className="text-slate-700">{application.job.location || "Toàn quốc"}</span></p>
              </div>
            </div>
          </div>

          {/* CV Document Box */}
          <div className="p-4 rounded-xl border border-blue-200 bg-[#EFF6FF]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white border border-blue-200 text-[#2563EB] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 text-[#2563EB]" />
              </div>
              <div>
                {application.resume ? (
                  <>
                    <p className="text-xs font-bold text-[#1F2937]">
                      {application.resume.originalFileName || "Hồ sơ đính kèm.pdf"}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                      Dung lượng: {Math.round((application.resume.fileSizeBytes || 0) / 1024)} KB · Trạng thái phân tích: {application.resume.parsingStatus}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-bold text-[#1F2937]">Không đính kèm CV</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Ứng viên nộp đơn bằng hồ sơ trên hệ thống.
                    </p>
                  </>
                )}
              </div>
            </div>

            {application.resume?.objectPath ? (
              <a
                href={`https://kewvyvxjeyjtxebkdfba.supabase.co/storage/v1/object/public/${application.resume.storageBucket || "resumes"}/${application.resume.objectPath}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#2563EB] text-white text-xs font-bold rounded-xl hover:bg-[#1D4ED8] transition shadow-xs shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Xem CV Gốc (PDF)
              </a>
            ) : application.resume ? (
              <span className="text-xs text-slate-400 italic">Đang đồng bộ lưu trữ file</span>
            ) : null}
          </div>

          {/* AI Matching Analysis */}
          <div className="rounded-xl border border-purple-200 bg-purple-50/30 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center">
                  <BrainCircuit className="w-4 h-4" />
                </div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-purple-900">
                  Phân Tích AI Matching & Đánh Giá Mức Độ Phù Hợp
                </h3>
              </div>
              {latestAi && getAiScoreBadge(Number(latestAi.overallScore))}
            </div>

            {latestAi ? (
              <div className="space-y-4">
                {/* Score breakdown bars */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="bg-white p-3 rounded-lg border border-purple-100 text-center">
                    <span className="text-[11px] text-slate-500 font-medium">Kỹ Năng (Skills)</span>
                    <p className="text-base font-bold text-purple-900 mt-1">
                      {latestAi.skillScore != null ? `${latestAi.skillScore}%` : "N/A"}
                    </p>
                  </div>
                  <div className="bg-white p-3 rounded-lg border border-purple-100 text-center">
                    <span className="text-[11px] text-slate-500 font-medium">Kinh Nghiệm</span>
                    <p className="text-base font-bold text-purple-900 mt-1">
                      {latestAi.experienceScore != null ? `${latestAi.experienceScore}%` : "N/A"}
                    </p>
                  </div>
                  <div className="bg-white p-3 rounded-lg border border-purple-100 text-center">
                    <span className="text-[11px] text-slate-500 font-medium">Học Vấn & Bằng Cấp</span>
                    <p className="text-base font-bold text-purple-900 mt-1">
                      {latestAi.educationScore != null ? `${latestAi.educationScore}%` : "N/A"}
                    </p>
                  </div>
                </div>

                {/* Reasoning summary */}
                {latestAi.reasoningSummary && (
                  <div className="space-y-1">
                    <span className="text-xs font-bold text-slate-700">Tóm tắt đánh giá của AI:</span>
                    <p className="text-xs text-slate-800 bg-white p-3.5 rounded-xl border border-purple-100 leading-relaxed">
                      {latestAi.reasoningSummary}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 italic py-2">
                Chưa có dữ liệu đánh giá AI Matching cho đơn ứng tuyển này.
              </p>
            )}
          </div>

          {/* Workflow History Timeline */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#2563EB]" /> Lịch Sử Chuyển Trạng Thái Tuyển Dụng
            </h3>

            {(!application.statusHistories || application.statusHistories.length === 0) ? (
              <p className="text-xs text-slate-400 italic py-3 text-center border border-dashed rounded-xl">
                Chưa có nhật ký thay đổi trạng thái nào được ghi nhận.
              </p>
            ) : (
              <div className="relative pl-6 space-y-4 border-l-2 border-slate-200 ml-2">
                {application.statusHistories.map((history) => (
                  <div key={history.id} className="relative group">
                    <div className="absolute -left-[31px] top-1.5 w-3 h-3 rounded-full bg-[#2563EB] ring-4 ring-white" />
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#1F2937]">
                          Chuyển sang: <strong className="text-[#2563EB]">{history.toStage}</strong>
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono">
                          {new Date(history.createdAt).toLocaleString("vi-VN", { timeZone: 'Asia/Ho_Chi_Minh' })}
                        </span>
                      </div>
                      {history.note && (
                        <p className="text-slate-600 text-[11px] italic bg-white p-2 rounded-lg border border-slate-100">
                          Ghi chú HR: {history.note}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Contract / Disputes Reference */}
          {(application.contract || (application.disputes && application.disputes.length > 0)) && (
            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                <ScrollText className="w-3.5 h-3.5" /> Hồ Sơ Hợp Đồng & Khiếu Nại Pháp Lý
              </h3>
              {application.contract && (
                <div className="text-xs text-slate-700">
                  Hợp đồng: <strong className="font-mono text-[#1F2937]">{application.contract.contractNumber}</strong> · Trạng thái: <strong>{application.contract.status}</strong>
                </div>
              )}
              {application.disputes && application.disputes.length > 0 && (
                <div className="text-xs text-rose-700 font-semibold">
                  Có {application.disputes.length} hồ sơ tranh chấp/khiếu nại liên quan tới ứng tuyển này!
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-[#E2E8F0] bg-slate-50 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-xs font-bold text-slate-700 bg-white border border-[#E2E8F0] hover:bg-slate-100 rounded-xl transition"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
