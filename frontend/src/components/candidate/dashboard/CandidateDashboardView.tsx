"use client";

import React from "react";
import Link from "next/link";
import {
  Briefcase,
  Calendar,
  Award,
  Sparkles,
  ArrowRight,
  MapPin,
  Clock,
  Video,
  FileText,
  Mail,
  ShieldCheck,
  CheckCircle2,
  ChevronRight,
  Upload,
  UserCheck,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { applicationStageLabels, applicationStageStyles } from "@/lib/application-stage";
import type { CandidateDashboardResponse } from "@/lib/candidate-api";
import { ResumeManagementModal } from "@/components/candidate/ResumeManagementModal";
import { interviewTypeLabels, type InterviewType } from "@/lib/interview-api";
import { formatDateTimeVN, formatDateVN, formatMoney, formatSalaryPeriod } from "@/lib/format";

const interviewTypeLabel = (type: string) => interviewTypeLabels[type as InterviewType] ?? type;
const applicationHref = (applicationId: string) =>
  `/candidate/applications?applicationId=${encodeURIComponent(applicationId)}`;

interface CandidateDashboardViewProps {
  data: CandidateDashboardResponse;
  token: string;
}

export function CandidateDashboardView({ data, token }: CandidateDashboardViewProps) {
  const { candidate, summary, upcomingInterviews, activeOffers, recentApplications, profileCompleteness } = data;

  const nextInterview = upcomingInterviews.length > 0 ? upcomingInterviews[0] : null;
  const primaryOffer = activeOffers.length > 0 ? activeOffers[0] : null;
  // The first interview is already in the banner; the sidebar lists the rest.
  const laterInterviews = upcomingInterviews.slice(1);

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 font-sans">
      {/* ─── Hero / Greeting Header ───────────────────────────────────── */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-[#1F2937] p-6 sm:p-8 shadow-2xs">
        <div className="absolute right-0 top-0 -mt-16 -mr-16 h-64 w-64 rounded-full bg-[#2563EB]/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EFF6FF] text-xs font-semibold text-[#2563EB] border border-blue-100">
              <span>SmartRecruit AI Dashboard</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Xin chào, <span className="text-[#2563EB]">{candidate.fullName}</span>
            </h1>
            <p className="text-sm text-slate-600 max-w-xl">
              {candidate.desiredTitle || "Ứng viên chuyên nghiệp"} • {candidate.email}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {candidate.reliabilityScore !== null && candidate.reliabilityScore !== undefined && (
              <div className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-emerald-50 border border-emerald-100 text-xs font-semibold text-slate-700">
                <ShieldCheck className="size-4 text-emerald-600" />
                <span>Độ uy tín: <strong className="text-emerald-700">{candidate.reliabilityScore}/100</strong></span>
              </div>
            )}
            <Button
              asChild
              className="rounded-2xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-xs shadow-sm"
            >
              <Link href="/candidate">
                <span>Khám phá việc làm</span>
                <ArrowRight className="size-4 ml-1.5" />
              </Link>
            </Button>
          </div>
        </div>
      </div>

      {/* ─── Urgent Action Banners ───────────────────────────────────── */}
      {primaryOffer && (
        <div className="rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 p-5 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-xl bg-amber-500 text-white shadow-xs shrink-0">
              <Award className="size-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-700 bg-amber-200/60 px-2 py-0.5 rounded-md">
                  Lời đề nghị nhận việc mới
                </span>
              </div>
              <h3 className="text-base font-bold text-[#1F2937] mt-1">
                {primaryOffer.companyName} đã gửi đề nghị tuyển dụng cho vị trí {primaryOffer.jobTitle}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Mức lương: <strong className="text-[#2563EB] font-bold">{formatMoney(primaryOffer.salary, primaryOffer.currency)}</strong>
                {formatSalaryPeriod(primaryOffer.salaryPeriod) ? ` / ${formatSalaryPeriod(primaryOffer.salaryPeriod)}` : ""}
                {primaryOffer.benefits ? ` • ${primaryOffer.benefits}` : ""}
              </p>
            </div>
          </div>
          <Button
            asChild
            className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0"
          >
            <Link href={applicationHref(primaryOffer.applicationId)}>
              Xem chi tiết đề nghị
              <ArrowRight className="size-3.5 ml-1.5" />
            </Link>
          </Button>
        </div>
      )}

      {nextInterview && (
        <div className="rounded-2xl border border-blue-200 bg-[#EFF6FF] p-5 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 rounded-xl bg-[#2563EB] text-white shadow-xs shrink-0">
              <Calendar className="size-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB] bg-blue-100 px-2 py-0.5 rounded-md">
                  Lịch phỏng vấn sắp diễn ra
                </span>
                <span className="text-xs text-slate-500 flex items-center gap-1">
                  <Clock className="size-3" />
                  {formatDateTimeVN(nextInterview.scheduledAt)}
                </span>
              </div>
              <h3 className="text-base font-bold text-[#1F2937] mt-1">
                {nextInterview.title} • {nextInterview.companyName} ({nextInterview.jobTitle})
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Thời lượng: {nextInterview.durationMinutes} phút • Hình thức: {interviewTypeLabel(nextInterview.type)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {nextInterview.locationOrLink && (
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl border-blue-300 text-[#2563EB] hover:bg-blue-100 text-xs font-semibold"
                asChild
              >
                <a href={nextInterview.locationOrLink} target="_blank" rel="noopener noreferrer">
                  <Video className="size-3.5 mr-1" />
                  Vào phòng họp
                </a>
              </Button>
            )}
            <Button
              asChild
              size="sm"
              className="rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold"
            >
              <Link href={applicationHref(nextInterview.applicationId)}>
                Chi tiết
                <ArrowRight className="size-3.5 ml-1" />
              </Link>
            </Button>
          </div>
        </div>
      )}

      {/* ─── KPI Stats Grid ─────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Card 1: Active Applications */}
        <Link href="/candidate/applications" className="group">
          <Card className="rounded-2xl border border-slate-200/80 bg-white hover:border-blue-400 hover:shadow-md transition-all duration-200">
            <CardContent className="p-5 flex items-center justify-between">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-500">Đơn đang ứng tuyển</p>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-extrabold text-[#1F2937]">{summary.activeApplications}</span>
                  <span className="text-xs text-slate-400">/ {summary.totalApplications} tổng số</span>
                </div>
                <p className="text-[11px] text-blue-600 font-medium group-hover:underline flex items-center gap-0.5">
                  Theo dõi trạng thái <ChevronRight className="size-3" />
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-[#EFF6FF] text-[#2563EB] group-hover:scale-105 transition-transform">
                <Briefcase className="size-6" />
              </div>
            </CardContent>
          </Card>
        </Link>

        {/* Card 2: Upcoming Interviews */}
        <Link href="/candidate/applications?stage=INTERVIEW_SCHEDULED" className="group">
          <Card className="rounded-2xl border border-slate-200/80 bg-white hover:border-blue-400 hover:shadow-md transition-all duration-200">
            <CardContent className="p-5 flex items-center justify-between">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-500">Lịch phỏng vấn</p>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-extrabold text-[#1F2937]">{summary.interviewsCount}</span>
                  <span className="text-xs text-slate-400">sắp diễn ra</span>
                </div>
                <p className="text-[11px] text-blue-600 font-medium group-hover:underline flex items-center gap-0.5">
                  Xem lịch chi tiết <ChevronRight className="size-3" />
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-indigo-50 text-indigo-600 group-hover:scale-105 transition-transform">
                <Calendar className="size-6" />
              </div>
            </CardContent>
          </Card>
        </Link>

        {/* Card 3: Pending Offers */}
        <Link href="/candidate/applications?stage=OFFERED" className="group">
          <Card className="rounded-2xl border border-slate-200/80 bg-white hover:border-blue-400 hover:shadow-md transition-all duration-200">
            <CardContent className="p-5 flex items-center justify-between">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-500">Đề nghị nhận việc</p>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-extrabold text-[#1F2937]">{summary.offersCount}</span>
                  <span className="text-xs text-slate-400">offer đang hiệu lực</span>
                </div>
                <p className="text-[11px] text-slate-500">
                  {summary.pendingOffersCount ?? 0} chờ phản hồi · {summary.acceptedOffersAwaitingContractCount ?? 0} đã đồng ý chờ ký
                </p>
                <p className="text-[11px] text-blue-600 font-medium group-hover:underline flex items-center gap-0.5">
                  Kiểm tra thư mời <ChevronRight className="size-3" />
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 text-amber-600 group-hover:scale-105 transition-transform">
                <Award className="size-6" />
              </div>
            </CardContent>
          </Card>
        </Link>

      </div>

      {/* ─── Main Content Grid: Left 2 Cols, Right 1 Col ─────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        {/* Left Column (Span 2) */}
        <div className="lg:col-span-2 space-y-8">
          {/* Profile completeness: compact when complete, checklist otherwise */}
          {profileCompleteness.score >= 100 ? (
            <Link
              href="/candidate/profile"
              className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5 text-sm font-semibold text-emerald-800 hover:border-emerald-300"
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald-600" />
                Hồ sơ đã hoàn thiện 100% — sẵn sàng cho AI Matching
              </span>
              <ChevronRight className="size-4" />
            </Link>
          ) : (
            <Card className="rounded-2xl border border-blue-100 bg-[#EFF6FF]/60 shadow-2xs overflow-hidden">
              <CardHeader className="pb-3 border-b border-blue-100/80 bg-white/70">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-5 text-[#2563EB]" />
                    <CardTitle className="text-sm font-bold text-[#1F2937]">
                      Nâng cao độ nổi bật hồ sơ ({profileCompleteness.score}%)
                    </CardTitle>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs text-[#2563EB] hover:bg-blue-100/60 font-semibold"
                    asChild
                  >
                    <Link href="/candidate/profile">Đi tới trang hồ sơ</Link>
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-5 space-y-4">
                {/* Progress bar */}
                <div className="space-y-1.5">
                  <div className="w-full bg-slate-200/80 rounded-full h-2.5 overflow-hidden">
                    <div
                      className="bg-gradient-to-r from-[#3B82F6] to-[#2563EB] h-2.5 rounded-full transition-all duration-500"
                      style={{ width: `${profileCompleteness.score}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>Mức cơ bản (0%)</span>
                    <span>Chuẩn AI Matching (70%)</span>
                    <span>Hoàn hảo (100%)</span>
                  </div>
                </div>

                {/* Checklist pills */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  <div className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${profileCompleteness.hasResume ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-white border-slate-200 text-slate-600"}`}>
                    <CheckCircle2 className={`size-4 ${profileCompleteness.hasResume ? "text-emerald-500" : "text-slate-300"}`} />
                    <span>CV đã tải lên</span>
                  </div>
                  <div className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${profileCompleteness.hasWorkExperience ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-white border-slate-200 text-slate-600"}`}>
                    <CheckCircle2 className={`size-4 ${profileCompleteness.hasWorkExperience ? "text-emerald-500" : "text-slate-300"}`} />
                    <span>Kinh nghiệm</span>
                  </div>
                  <div className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${profileCompleteness.hasEducation ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-white border-slate-200 text-slate-600"}`}>
                    <CheckCircle2 className={`size-4 ${profileCompleteness.hasEducation ? "text-emerald-500" : "text-slate-300"}`} />
                    <span>Học vấn</span>
                  </div>
                  <div className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${profileCompleteness.hasSkills ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-white border-slate-200 text-slate-600"}`}>
                    <CheckCircle2 className={`size-4 ${profileCompleteness.hasSkills ? "text-emerald-500" : "text-slate-300"}`} />
                    <span>Kỹ năng (≥3)</span>
                  </div>
                </div>

                {/* Actionable tips */}
                {profileCompleteness.tips.length > 0 && (
                  <div className="space-y-1.5 pt-2">
                    <p className="text-xs font-bold text-slate-700">Gợi ý bổ sung nhanh:</p>
                    <ul className="space-y-1">
                      {profileCompleteness.tips.slice(0, 3).map((tip, idx) => (
                        <li key={idx} className="text-xs text-slate-600 flex items-start gap-2">
                          <span className="size-1.5 rounded-full bg-[#2563EB] mt-1.5 shrink-0" />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Application Pipeline Stages Funnel */}
          <Card className="rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-bold text-[#1F2937] flex items-center gap-2">
                  <TrendingUp className="size-4 text-[#2563EB]" />
                  Tiến trình đơn ứng tuyển của bạn
                </CardTitle>
                <Link
                  href="/candidate/applications"
                  className="text-xs font-semibold text-[#2563EB] hover:underline"
                >
                  Xem tất cả ({summary.totalApplications})
                </Link>
              </div>
            </CardHeader>
            <CardContent className="p-5">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-center">
                  <span className="text-xs text-slate-500 font-medium">Nhận đơn</span>
                  <p className="text-xl font-extrabold text-[#1F2937] mt-1">
                    {summary.stageCounts.RECEIVED || 0}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-center">
                  <span className="text-xs text-blue-700 font-medium">Sơ tuyển</span>
                  <p className="text-xl font-extrabold text-blue-900 mt-1">
                    {(summary.stageCounts.SCREENING || 0) + (summary.stageCounts.SHORTLISTED || 0)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-violet-50/70 border border-violet-100 text-center">
                  <span className="text-xs text-violet-700 font-medium">Phỏng vấn</span>
                  <p className="text-xl font-extrabold text-violet-900 mt-1">
                    {(summary.stageCounts.INTERVIEW_SCHEDULED || 0) + (summary.stageCounts.INTERVIEWED || 0)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-100 text-center">
                  <span className="text-xs text-amber-700 font-medium">Đề nghị việc</span>
                  <p className="text-xl font-extrabold text-amber-900 mt-1">
                    {summary.stageCounts.OFFERED || 0}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-100 text-center col-span-2 sm:col-span-1">
                  <span className="text-xs text-emerald-700 font-medium">Đã tuyển dụng</span>
                  <p className="text-xl font-extrabold text-emerald-900 mt-1">
                    {summary.stageCounts.HIRED || 0}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-600">
                  Chưa phù hợp: {summary.stageCounts.REJECTED || 0}
                </span>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-600">
                  Đã rút hồ sơ: {summary.stageCounts.WITHDRAWN || 0}
                </span>
                {(summary.expiredOffersCount ?? 0) > 0 && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-700">
                    Offer đã hết hạn: {summary.expiredOffersCount}
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Recent Applications List */}
          <Card className="rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-bold text-[#1F2937] flex items-center gap-2">
                  <Briefcase className="size-4 text-[#2563EB]" />
                  Đơn ứng tuyển gần đây
                </CardTitle>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-xs text-[#2563EB] hover:bg-blue-50 font-semibold"
                  asChild
                >
                  <Link href="/candidate/applications">
                    Xem tất cả đơn
                    <ChevronRight className="size-3.5 ml-1" />
                  </Link>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-5">
              {recentApplications.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-50 text-[#2563EB] mx-auto flex items-center justify-center">
                    <Briefcase className="size-6" />
                  </div>
                  <p className="text-sm font-semibold text-slate-700">Bạn chưa nộp đơn ứng tuyển nào</p>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Khám phá hàng trăm cơ hội việc làm công nghệ phù hợp với hồ sơ của bạn trên SmartRecruit AI.
                  </p>
                  <Button
                    asChild
                    className="rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold"
                  >
                    <Link href="/candidate">Khám phá việc làm ngay</Link>
                  </Button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {recentApplications.map((app) => {
                    const stageKey = app.currentStage as keyof typeof applicationStageLabels;
                    const stageLabel = applicationStageLabels[stageKey] || app.currentStage;
                    const stageStyle = applicationStageStyles[stageKey] || "border-slate-200 bg-slate-100 text-slate-700";

                    return (
                      <div key={app.id} className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 group">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/candidate/jobs/${app.jobId}`}
                              className="text-sm font-bold text-[#1F2937] hover:text-[#2563EB] transition-colors line-clamp-1"
                            >
                              {app.jobTitle}
                            </Link>
                            {app.hasUnreadUpdate && (
                              <span
                                title="Có cập nhật mới"
                                className="size-2 rounded-full bg-rose-500 animate-pulse ring-2 ring-white shrink-0"
                              />
                            )}
                          </div>
                          <p className="text-xs text-slate-600 font-medium">{app.companyName}</p>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                            <span className="flex items-center gap-1">
                              <MapPin className="size-3" />
                              {app.location}
                            </span>
                            <span className="flex items-center gap-1">
                              <Clock className="size-3" />
                              Ứng tuyển: {formatDateVN(app.appliedAt)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 self-start sm:self-center shrink-0">
                          <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${stageStyle}`}>
                            {stageLabel}
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="rounded-xl text-xs font-semibold text-slate-600 hover:text-[#2563EB] hover:bg-blue-50"
                            asChild
                          >
                            <Link href={applicationHref(app.id)}>
                              Xem tiến trình
                              <ArrowRight className="size-3.5 ml-1" />
                            </Link>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column (Span 1) */}
        <div className="space-y-8">
          {/* Upcoming Schedule Widget (hidden when the only interview is already in the banner) */}
          {(upcomingInterviews.length === 0 || laterInterviews.length > 0) && (
          <Card className="rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-bold text-[#1F2937] flex items-center gap-2">
                  <Calendar className="size-4 text-[#2563EB]" />
                  {laterInterviews.length > 0 ? "Lịch phỏng vấn tiếp theo" : "Lịch hẹn phỏng vấn"}
                </CardTitle>
                {laterInterviews.length > 0 && (
                  <span className="text-xs text-slate-500 font-medium">
                    {laterInterviews.length} lịch
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent className="p-5">
              {upcomingInterviews.length === 0 ? (
                <div className="py-6 text-center space-y-2">
                  <Calendar className="size-8 text-slate-300 mx-auto" />
                  <p className="text-xs font-semibold text-slate-600">Chưa có lịch phỏng vấn nào</p>
                  <p className="text-[11px] text-slate-400">
                    Khi nhà tuyển dụng mời phỏng vấn, thời gian và link phòng họp sẽ xuất hiện ở đây.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {laterInterviews.map((int) => (
                    <div
                      key={int.id}
                      className="p-3.5 rounded-xl border border-blue-100 bg-[#EFF6FF]/50 space-y-2 hover:border-blue-300 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-[#1F2937] line-clamp-1">{int.title}</p>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-[#2563EB] shrink-0">
                          {interviewTypeLabel(int.type)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 font-medium">{int.companyName}</p>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                        <Clock className="size-3 text-[#2563EB]" />
                        <span>
                          {formatDateTimeVN(int.scheduledAt, {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        <span>• {int.durationMinutes} phút</span>
                      </div>
                      {int.locationOrLink && (
                        <div className="pt-1">
                          <Button
                            variant="outline"
                            size="sm"
                            className="w-full h-7 rounded-lg border-blue-300 text-[#2563EB] hover:bg-blue-100 text-[11px] font-semibold"
                            asChild
                          >
                            <a href={int.locationOrLink} target="_blank" rel="noopener noreferrer">
                              <Video className="size-3 mr-1" />
                              Vào phòng họp trực tuyến
                            </a>
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          )}

          {/* Talent Pool & Recruiter Visibility Card */}
          <Card className="rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-sm font-bold text-[#1F2937] flex items-center gap-2">
                <UserCheck className="size-4 text-[#2563EB]" />
                Tuyển dụng chủ động
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <span className="text-xs font-bold text-slate-800">Trạng thái hồ sơ</span>
                  <p className="text-[11px] text-slate-500">
                    {candidate.jobSeekingEnabled
                      ? "Nhà tuyển dụng có thể tìm thấy và gửi lời mời"
                      : "Hồ sơ đang ẩn đối với nhà tuyển dụng"}
                  </p>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${candidate.jobSeekingEnabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
                  {candidate.jobSeekingEnabled ? "Đang mở" : "Đang tắt"}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Mail className="size-4 text-blue-600" />
                  <span className="text-xs font-semibold text-slate-700">Lời mời ứng tuyển</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-extrabold text-[#2563EB]">
                    {summary.pendingInvitationsCount}
                  </span>
                  <span className="text-xs text-slate-400">mới</span>
                </div>
              </div>

              <Button
                variant="outline"
                size="sm"
                className="w-full rounded-xl border-slate-200 hover:bg-slate-50 text-xs font-semibold"
                asChild
              >
                <Link href="/candidate/invitations">
                  Xem danh sách lời mời
                  <ArrowRight className="size-3.5 ml-1.5" />
                </Link>
              </Button>
            </CardContent>
          </Card>

          {/* Quick Actions Shortcuts */}
          <Card className="rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <CardTitle className="text-sm font-bold text-[#1F2937]">Lối tắt nhanh</CardTitle>
            </CardHeader>
            <CardContent className="p-3 space-y-1">
              <ResumeManagementModal
                currentPrimaryResumeId={candidate.primaryResumeId ?? undefined}
                onSuccess={() => {
                  window.location.reload();
                }}
                trigger={
                  <Button
                    variant="ghost"
                    className="w-full justify-start rounded-xl text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#2563EB] h-9"
                  >
                    <FileText className="size-4 mr-2.5 text-[#2563EB]" />
                    Quản lý CV & Đặt CV chính
                  </Button>
                }
              />
              <Button
                variant="ghost"
                className="w-full justify-start rounded-xl text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#2563EB] h-9"
                asChild
              >
                <Link href="/candidate/profile">
                  <Upload className="size-4 mr-2.5 text-[#2563EB]" />
                  Chỉnh sửa hồ sơ cá nhân
                </Link>
              </Button>
              <Button
                variant="ghost"
                className="w-full justify-start rounded-xl text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#2563EB] h-9"
                asChild
              >
                <Link href="/candidate/verification">
                  <ShieldCheck className="size-4 mr-2.5 text-[#2563EB]" />
                  Xác minh danh tính & bằng cấp
                </Link>
              </Button>
              <Button
                variant="ghost"
                className="w-full justify-start rounded-xl text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#2563EB] h-9"
                asChild
              >
                <Link href="/candidate/billing">
                  <Sparkles className="size-4 mr-2.5 text-amber-500" />
                  Nâng cấp gói tìm việc VIP
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
