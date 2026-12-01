/* eslint-disable @next/next/no-img-element */
"use client";

import React, { useState, useEffect } from "react";
import {
  Briefcase,
  Users,
  Calendar,
  Video,
  CheckCircle2,
  RotateCw,
  Filter,
  AlertCircle,
  ArrowRight,
  ChevronRight,
  Layers,
  Flame,
  Search,
  Plus,
  Sparkles,
  Info,
} from "lucide-react";
import {
  getRecruiterActionHub,
  getRecruiterAnalytics,
  getRecruiterJobs,
  type RecruiterActionHubData,
  type RecruiterAnalyticsData,
  type PendingCandidateActionItem,
  type ActionQueueItem,
  type UpcomingInterviewItem,
  type JobPostingData,
} from "@/lib/recruiter-api";
import { parseISO, format } from "date-fns";

export interface DashboardTabProps {
  token: string;
  onOpenCreateJob: () => void;
  onNavigateToInterviews: (interviewId?: string) => void;
  onNavigateToJob: (jobId: string, tab?: "info" | "candidates") => void;
  onNavigateToApplication: (applicationId: string, jobId?: string) => void;
  onNavigateToJobsList: (status?: 'ALL' | 'CLOSED') => void;
}

export function DashboardTab({
  token,
  onOpenCreateJob,
  onNavigateToInterviews,
  onNavigateToJob,
  onNavigateToApplication,
  onNavigateToJobsList,
}: DashboardTabProps) {
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [jobSearch, setJobSearch] = useState("");
  const [candidateFilterTab, setCandidateFilterTab] = useState<"all" | "ai_review" | "new_apply" | "reschedule">("all");
  const [jobsList, setJobsList] = useState<JobPostingData[]>([]);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [hubResult, setHubResult] = useState<{
    jobId: string;
    version: number;
    data?: RecruiterActionHubData;
  } | null>(null);
  const [analyticsResult, setAnalyticsResult] = useState<{
    jobId: string;
    version: number;
    data?: RecruiterAnalyticsData;
    status?: 'restricted' | 'error';
  } | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    getRecruiterJobs(token, { status: 'PUBLISHED', limit: 100 })
      .then(({ data }) => { if (active) setJobsList(data); })
      .catch(() => { if (active) setJobsList([]); });
    return () => { active = false; };
  }, [token, refreshVersion]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const scope = { jobId: selectedJobId, version: refreshVersion };
    const jobId = selectedJobId || undefined;
    getRecruiterActionHub(token, jobId)
      .then((data) => { if (active) setHubResult({ ...scope, data }); })
      .catch(() => { if (active) setHubResult(scope); });
    getRecruiterAnalytics(token, jobId)
      .then((data) => { if (active) setAnalyticsResult({ ...scope, data }); })
      .catch((error: unknown) => {
        const restricted = typeof error === 'object' && error !== null &&
          'status' in error && error.status === 403;
        if (active) setAnalyticsResult({ ...scope, status: restricted ? 'restricted' : 'error' });
      });
    return () => { active = false; };
  }, [selectedJobId, token, refreshVersion]);

  const currentHub = hubResult?.jobId === selectedJobId && hubResult.version === refreshVersion
    ? hubResult : null;
  const currentAnalytics = analyticsResult?.jobId === selectedJobId && analyticsResult.version === refreshVersion
    ? analyticsResult : null;
  const hubData = currentHub?.data;
  const loading = Boolean(token) && !currentHub;
  const error = currentHub && !hubData ? 'Không thể tải dữ liệu tổng quan tuyển dụng.' : null;
  const scoreDistribution = currentAnalytics?.data?.scoreDistribution ?? [];
  const scoredCount = scoreDistribution.reduce((total, item) => total + item.count, 0);
  const refresh = () => setRefreshVersion((version) => version + 1);

  const kpis = hubData?.kpis;
  const todayInterviews: UpcomingInterviewItem[] = hubData?.todayInterviews || [];
  const upcomingInterviews: UpcomingInterviewItem[] = hubData?.upcomingInterviews || [];
  const actionQueue: ActionQueueItem[] = hubData?.actionQueue || [];
  const pendingActions: PendingCandidateActionItem[] = hubData?.pendingCandidateActions || [];
  const pendingCount = kpis?.pendingActions ?? pendingActions.length;

  // Categorize pending candidate actions
  const aiReviewActions = pendingActions.filter(a => a.actionType === 'AI_INTERVIEW_REVIEW');
  const newApplyActions = pendingActions.filter(a => a.actionType === 'NEW_APPLICATION');
  const rescheduleActions = pendingActions.filter(a => a.actionType === 'RESCHEDULE_REQUEST');

  // Filter candidate items by selected tab and search query
  const filteredCandidates = pendingActions.filter(cand => {
    if (candidateFilterTab === 'ai_review') return cand.actionType === 'AI_INTERVIEW_REVIEW';
    if (candidateFilterTab === 'new_apply') return cand.actionType === 'NEW_APPLICATION';
    if (candidateFilterTab === 'reschedule') return cand.actionType === 'RESCHEDULE_REQUEST';
    return true;
  }).filter(cand => {
    const q = searchQuery.trim().toLowerCase();
    return (
      cand.candidateName.toLowerCase().includes(q) ||
      cand.jobTitle.toLowerCase().includes(q) ||
      cand.jobCode.toLowerCase().includes(q)
    );
  });

  // Filter action queue jobs by search query
  const filteredQueue = actionQueue.filter((item: ActionQueueItem) => {
    const q = jobSearch.trim().toLowerCase();
    return (
      item.title.toLowerCase().includes(q) ||
      item.jobCode.toLowerCase().includes(q) ||
      item.departmentName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* 1. Header Toolbar: Action-First Focus, Filter & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-[#2563EB] text-white shadow-xs shrink-0">
            <Layers className="size-5" />
          </div>
          <div>
            <h1 className="text-base font-extrabold text-[#1F2937]">
              Dashboard Điều Hành Tuyển Dụng
            </h1>
            <p className="text-xs text-slate-500">
              Hàng đợi xử lý hồ sơ, bài phỏng vấn AI chờ HR chấm điểm và lịch phỏng vấn
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Job Filter Dropdown */}
          <div className="flex items-center gap-2">
            <Filter className="size-3.5 text-[#2563EB]" />
            <select
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
              className="rounded-xl border border-blue-200 bg-[#EFF6FF] px-3 py-2 text-xs font-bold text-[#1F2937] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100 transition-all cursor-pointer max-w-[220px]"
            >
              <option value="">Tất cả vị trí ({jobsList.length} tin)</option>
              {jobsList.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title}
                </option>
              ))}
            </select>
          </div>

          {/* Refresh Button */}
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="flex size-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-[#EFF6FF] hover:text-[#2563EB] transition-colors disabled:opacity-50 shrink-0"
            title="Làm mới dữ liệu"
          >
            <RotateCw className={`size-4 ${loading ? "animate-spin text-[#2563EB]" : ""}`} />
          </button>

          {/* Create Job CTA */}
          <button
            onClick={onOpenCreateJob}
            className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 active:scale-[0.98]"
          >
            <Plus className="size-4" />
            <span>Tạo tin tuyển dụng</span>
          </button>
        </div>
      </div>

      {/* Error state banner with retry */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <AlertCircle className="size-5 text-rose-600 shrink-0" />
            <p className="text-xs font-bold text-rose-800">{error}</p>
          </div>
          <button
            onClick={refresh}
            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-colors"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* 2. 4 Action KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Tin đang mở */}
        <div
          onClick={() => onNavigateToJobsList()}
          className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs hover:border-blue-300 hover:shadow-sm transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Tin đang mở</span>
            <div className="p-2 rounded-xl bg-blue-50 text-[#2563EB] group-hover:bg-[#2563EB] group-hover:text-white transition-colors">
              <Briefcase className="size-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-[#1F2937]">
              {loading || error ? "–" : kpis?.openJobs ?? jobsList.length}
            </span>
            <span className="text-xs font-semibold text-[#2563EB] flex items-center gap-0.5">
              Quản lý tin <ChevronRight className="size-3" />
            </span>
          </div>
        </div>

        {/* KPI 2: Tổng hồ sơ */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Tổng hồ sơ</span>
            <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
              <Users className="size-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-[#1F2937]">
              {loading || error ? "–" : kpis?.totalApplications ?? 0}
            </span>
            <span className="text-xs text-slate-400">Hồ sơ đã nộp</span>
          </div>
        </div>

        <div className={'relative rounded-2xl border p-4 shadow-xs ' + (pendingCount > 0 ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white')}>
          <div className="flex items-center justify-between gap-2">
            <span className={'text-xs font-bold uppercase tracking-wider ' + (pendingCount > 0 ? 'text-amber-900' : 'text-slate-600')}>Cần xử lý</span>
            <div className={'rounded-xl p-2 ' + (pendingCount > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600')}>
              {pendingCount > 0 ? <Flame className="size-4" /> : <CheckCircle2 className="size-4" />}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-3xl font-extrabold text-slate-900">{loading || error ? '–' : pendingCount}</span>
            {pendingCount > 0 ? (
              <a href="#recruiter-pending-actions" className="inline-flex items-center gap-0.5 text-xs font-semibold text-amber-900 hover:underline after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-amber-700">
                Xem hàng đợi <ChevronRight aria-hidden="true" className="size-3" />
              </a>
            ) : !loading && !error ? (
              <span className="text-xs text-slate-600">Không có tác vụ cần xử lý</span>
            ) : null}
          </div>
        </div>

        {/* KPI 4: Phỏng vấn sắp tới */}
        <div
          onClick={() => onNavigateToInterviews()}
          className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs hover:border-emerald-300 hover:shadow-sm transition-all cursor-pointer group flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Phỏng vấn sắp tới</span>
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
              <Calendar className="size-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-3xl font-extrabold text-[#1F2937]">
              {loading || error ? "–" : kpis?.upcomingInterviews ?? upcomingInterviews.length}
            </span>
            <span className="text-xs font-semibold text-emerald-600 flex items-center gap-0.5">
              {todayInterviews.length > 0 ? `${todayInterviews.length} ca hôm nay` : "Xem lịch"} <ChevronRight className="size-3" />
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <section id="recruiter-pending-actions" tabIndex={-1} aria-labelledby="pending-actions-heading" className="scroll-mt-24 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-8">
            <div className="flex flex-col gap-3 border-b border-slate-200 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 id="pending-actions-heading" className="text-sm font-bold text-slate-900">Việc cần xử lý</h2>
                  {pendingActions.length > 0 && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">
                      {pendingActions.length} tác vụ đang hiển thị
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Bao gồm bài phỏng vấn AI chờ chấm điểm, hồ sơ mới nộp và yêu cầu đổi lịch
                </p>
              </div>

              {/* Filter tabs */}
              <div className="flex w-fit flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold text-slate-700">
                <button
                  aria-pressed={candidateFilterTab === "all"}
                  onClick={() => setCandidateFilterTab("all")}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    candidateFilterTab === "all" ? "bg-white text-[#2563EB] shadow-2xs" : "hover:text-slate-900"
                  }`}
                >
                  Tất cả ({pendingActions.length})
                </button>
                <button
                  aria-pressed={candidateFilterTab === "ai_review"}
                  onClick={() => setCandidateFilterTab("ai_review")}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    candidateFilterTab === "ai_review" ? "bg-white text-[#2563EB] shadow-2xs" : "hover:text-slate-900"
                  }`}
                >
                  Bài AI chờ chấm ({aiReviewActions.length})
                </button>
                <button
                  aria-pressed={candidateFilterTab === "new_apply"}
                  onClick={() => setCandidateFilterTab("new_apply")}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    candidateFilterTab === "new_apply" ? "bg-white text-[#2563EB] shadow-2xs" : "hover:text-slate-900"
                  }`}
                >
                  Hồ sơ mới ({newApplyActions.length})
                </button>
                <button
                  aria-pressed={candidateFilterTab === "reschedule"}
                  onClick={() => setCandidateFilterTab("reschedule")}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    candidateFilterTab === "reschedule" ? "bg-white text-[#2563EB] shadow-2xs" : "hover:text-slate-900"
                  }`}
                >
                  Đổi lịch ({rescheduleActions.length})
                </button>
              </div>
              {pendingActions.length > 0 && (
                <label className="relative block w-full sm:max-w-xs">
                  <span className="sr-only">Tìm trong việc cần xử lý</span>
                  <Search aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                  <input type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Tìm ứng viên, vị trí, mã tin…"
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900" />
                </label>
              )}
            </div>

            {/* Candidate tasks */}
            {loading || error ? (
              <p role="status" className="p-4 text-sm text-slate-600">
                {loading ? 'Đang tải việc cần xử lý…' : 'Không tải được hàng đợi.'}
              </p>
            ) : filteredCandidates.length > 0 ? (
              <div className="divide-y divide-slate-100 text-xs">
                {filteredCandidates.map((cand) => {
                  const isAiReview = cand.actionType === 'AI_INTERVIEW_REVIEW';
                  const isReschedule = cand.actionType === 'RESCHEDULE_REQUEST';
                  const isNewApply = cand.actionType === 'NEW_APPLICATION';

                  return (
                    <div
                      key={cand.applicationId}
                      className={`p-4 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isAiReview ? "bg-blue-50/20 hover:bg-blue-50/50" : isReschedule ? "bg-violet-50/20 hover:bg-violet-50/50" : "hover:bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Avatar */}
                        <div className="size-10 rounded-full bg-blue-100 text-[#2563EB] font-extrabold text-sm flex items-center justify-center border border-blue-200 shrink-0">
                          {cand.avatarUrl ? (
                            <img src={cand.avatarUrl} alt={cand.candidateName} className="size-full rounded-full object-cover" />
                          ) : (
                            cand.candidateName.charAt(0).toUpperCase()
                          )}
                        </div>

                        {/* 2-Line Body */}
                        <div className="min-w-0">
                          {/* Line 1: Name + Status Badge + Time */}
                          <div className="flex items-center gap-2 flex-wrap">
                            <span 
                              onClick={() => onNavigateToApplication(cand.applicationId, cand.jobId)}
                              className="font-bold text-[#1F2937] hover:text-[#2563EB] cursor-pointer transition-colors"
                            >
                              {cand.candidateName}
                            </span>

                            {isAiReview && (
                              <span className="px-2 py-0.5 rounded bg-blue-100 text-[#2563EB] font-bold text-[10px]">
                                {cand.actionLabel}
                              </span>
                            )}

                            {isReschedule && (
                              <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-800 font-bold text-[10px]">
                                {cand.actionLabel}
                              </span>
                            )}

                            {isNewApply && cand.aiScore && cand.aiScore >= 80 && (
                              <span className="font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">
                                {cand.actionLabel}
                              </span>
                            )}

                            {isNewApply && (!cand.aiScore || cand.aiScore < 80) && (
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-bold text-[10px]">
                                {cand.actionLabel}
                              </span>
                            )}

                            <span className="text-[10px] text-slate-400">
                              · {new Date(cand.appliedAt).toLocaleDateString("vi-VN", { timeZone: 'Asia/Ho_Chi_Minh' })}
                            </span>
                          </div>

                          {/* Line 2: Role applied & Key details */}
                          <p className="text-slate-600 mt-0.5 truncate">
                            Vị trí: <strong>{cand.jobTitle}</strong>
                            {isReschedule && cand.rescheduleNote && (
                              <span className="text-violet-700 font-medium ml-1">· Lý do: {cand.rescheduleNote}</span>
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Right Action Buttons */}
                      <div className="shrink-0 self-end sm:self-center flex items-center gap-2">
                        {isAiReview && (
                          <button
                            onClick={() => onNavigateToApplication(cand.applicationId, cand.jobId)}
                            className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-xs shadow-xs transition-all flex items-center gap-1.5 active:scale-[0.98]"
                          >
                            Mở hồ sơ để chấm
                          </button>
                        )}

                        {isReschedule && (
                          <button
                            type="button"
                            onClick={() => cand.rescheduleInterviewId
                              ? onNavigateToInterviews(cand.rescheduleInterviewId)
                              : onNavigateToApplication(cand.applicationId, cand.jobId)}
                            className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700"
                          >
                            {cand.rescheduleInterviewId ? 'Xem đề xuất' : 'Xem hồ sơ'}
                          </button>
                        )}

                        {isNewApply && (
                          <button
                            type="button"
                            onClick={() => onNavigateToApplication(cand.applicationId, cand.jobId)}
                            className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700"
                          >
                            Xem hồ sơ
                          </button>
                        )}

                        {!isAiReview && !isReschedule && !isNewApply && (
                          <button
                            onClick={() => onNavigateToApplication(cand.applicationId, cand.jobId)}
                            className="px-3 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-xs transition-colors"
                          >
                            Xem hồ sơ
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-8 text-center flex flex-col items-center justify-center space-y-2">
                <div className="size-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <CheckCircle2 className="size-5" />
                </div>
                <p className="text-sm font-semibold text-slate-900">
                  {pendingActions.length ? 'Không có tác vụ khớp bộ lọc.' : 'Không có tác vụ cần xử lý.'}
                </p>
                {pendingActions.length > 0 && (
                  <button type="button" className="text-sm font-semibold text-blue-700 hover:underline" onClick={() => {
                    setSearchQuery('');
                    setCandidateFilterTab('all');
                  }}>Xóa bộ lọc</button>
                )}
              </div>
            )}
          </section>

        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Calendar aria-hidden="true" className="size-4 text-blue-600" /> Lịch phỏng vấn
            </h2>
            <button type="button" onClick={() => onNavigateToInterviews()} className="text-xs font-semibold text-blue-700 hover:underline">
              Xem tất cả
            </button>
          </div>
          {loading ? (
            <p role="status" className="text-sm text-slate-600">Đang tải lịch phỏng vấn…</p>
          ) : error ? (
            <p className="text-sm text-slate-600">Không tải được lịch phỏng vấn.</p>
          ) : (
            [
              { label: 'Hôm nay', interviews: todayInterviews, empty: 'Không có lịch cần thực hiện hôm nay.' },
              { label: 'Sắp tới', interviews: upcomingInterviews, empty: 'Chưa có buổi phỏng vấn sắp tới.' },
            ].map(({ label, interviews, empty }) => (
              <div key={label} className="space-y-1.5">
                <h3 className="text-xs font-bold text-slate-800">{label}</h3>
                {interviews.length > 0 ? (
                  <ul className="divide-y divide-slate-100">
                    {interviews.map((item) => (
                      <li key={item.id}>
                        <button type="button" onClick={() => onNavigateToInterviews(item.id)}
                          className="flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-md px-1 py-2 text-left hover:bg-slate-50">
                          <span className="min-w-0">
                            <span className="block break-words text-sm font-semibold text-slate-900">{item.candidate.fullName}</span>
                            <span className="block break-words text-xs text-slate-600">{item.job.title}</span>
                          </span>
                          <time dateTime={item.scheduledAt} className="shrink-0 text-xs font-semibold text-blue-700">
                            {format(parseISO(item.scheduledAt), label === 'Hôm nay' ? 'HH:mm' : 'dd/MM · HH:mm')}
                          </time>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-600">{empty}</p>
                )}
              </div>
            ))
          )}
        </section>

          {/* CARD B: TIẾN ĐỘ BÀI TUYỂN DỤNG ĐANG MỞ (JOB PIPELINE) */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Tin đang mở ({filteredQueue.length})</h2>
                <p className="text-xs text-slate-500 mt-0.5">Khối lượng hồ sơ thực tế và tình trạng xử lý theo từng bài đăng</p>
              </div>
              <button
                onClick={() => onNavigateToJobsList()}
                className="text-xs font-bold text-[#2563EB] hover:underline flex items-center gap-1"
              >
                Xem tất cả tin <ChevronRight className="size-3.5" />
              </button>
              {actionQueue.length > 0 && (
                <label className="relative block w-full sm:max-w-xs">
                  <span className="sr-only">Tìm trong tin đang mở</span>
                  <Search aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
                  <input type="search" value={jobSearch} onChange={(event) => setJobSearch(event.target.value)}
                    placeholder="Tìm vị trí, mã tin, phòng ban…"
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900" />
                </label>
              )}
            </div>

            {loading ? (
              <div className="p-4 space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-24 bg-slate-100 rounded-xl animate-pulse"></div>
                ))}
              </div>
            ) : error ? (
              <p className="p-4 text-sm text-slate-600">Không tải được danh sách tin đang mở.</p>
            ) : filteredQueue.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {filteredQueue.map((job: ActionQueueItem) => {
                  return (
                    <div key={job.jobId} className="p-5 hover:bg-slate-50/50 transition-colors">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                        <div className="space-y-2 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] font-extrabold px-2 py-0.5 rounded bg-blue-50 text-[#2563EB] border border-blue-100">
                              {job.jobCode}
                            </span>
                            <span className="text-xs font-semibold text-slate-500">{job.departmentName}</span>
                          </div>
                          <h3 className="text-sm font-bold text-slate-900">{job.title}</h3>

                          {/* Workload badges */}
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {job.highMatchCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <Sparkles className="size-3 text-emerald-600" />
                                {job.highMatchCount} ứng viên AI khớp cao (≥{job.autoShortlistThreshold}%)
                              </span>
                            )}
                            {job.pendingReviewCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
                                <Video className="size-3 text-[#2563EB]" />
                                {job.pendingReviewCount} bài AI / CV chờ HR chấm
                              </span>
                            )}
                            {job.rescheduleCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg bg-violet-50 text-violet-700 border border-violet-200">
                                <Calendar className="size-3 text-violet-600" />
                                {job.rescheduleCount} ứng viên xin đổi lịch
                              </span>
                            )}
                            {job.highMatchCount === 0 && job.pendingReviewCount === 0 && job.rescheduleCount === 0 && (
                              <span className="text-xs font-medium text-slate-400 px-2 py-0.5 rounded bg-slate-50 border border-slate-200">
                                Đã xử lý hết hồ sơ cần duyệt
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-2 shrink-0">
                          <span className="text-xs text-slate-400 font-medium">
                            {job.totalApplications} hồ sơ đã nộp
                          </span>
                          <button
                            onClick={() => onNavigateToJob(job.jobId, "candidates")}
                            className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs active:scale-[0.98]"
                          >
                            <span>Xem danh sách ứng viên</span>
                            <ArrowRight className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2 p-6 text-center text-sm text-slate-700">
                <p>{jobSearch.trim() || selectedJobId ? 'Không có tin đang mở khớp bộ lọc.' : 'Bạn chưa có tin đang mở.'}</p>
                {jobSearch.trim() || selectedJobId ? (
                  <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={() => {
                    setJobSearch('');
                    setSelectedJobId('');
                  }}>Xóa bộ lọc</button>
                ) : (
                  <div className="flex flex-wrap justify-center gap-3">
                    <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={onOpenCreateJob}>Tạo tin tuyển dụng</button>
                    <button type="button" className="font-semibold text-blue-700 hover:underline" onClick={() => onNavigateToJobsList('CLOSED')}>Xem tin đã đóng</button>
                  </div>
                )}
              </div>
            )}
          </section>

        <div className="space-y-4 lg:col-span-4">
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900">Phân bố điểm phù hợp CV–JD</h3>
              {scoredCount > 0 && <span className="text-xs text-slate-600">{scoredCount} hồ sơ có điểm</span>}
            </div>
            {scoredCount > 0 ? (
              <div className="space-y-2">
                {scoreDistribution.map((item) => (
                  <div key={item.range}>
                    <div className="mb-1 flex flex-wrap justify-between gap-x-2 text-xs text-slate-700">
                      <span>{item.range}%</span>
                      <span>{item.count} hồ sơ ({item.percentage}%)</span>
                    </div>
                    <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full" style={{ width: item.percentage + '%', backgroundColor: item.color }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p role="status" className="py-3 text-sm text-slate-600">
                {!currentAnalytics
                  ? 'Đang tải dữ liệu phân tích…'
                  : currentAnalytics.status === 'restricted'
                    ? 'Thống kê này thuộc gói HR Pro.'
                    : currentAnalytics.status === 'error'
                      ? 'Không tải được dữ liệu phân tích. Hãy thử làm mới.'
                      : 'Chưa có hồ sơ được chấm điểm phù hợp.'}
              </p>
            )}
          </section>

          {/* Widget 3: Ghi chú quy trình phỏng vấn AI cho HR */}
          <div className="p-4 rounded-2xl bg-[#EFF6FF] border border-blue-200 text-xs text-blue-900 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-xs text-[#2563EB]">
              <Info className="size-4" />
              <span>Quy trình Chấm điểm Phỏng vấn AI</span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-600">
              Hệ thống AI tự động ghi hình và chuyển giọng nói thành văn bản (transcript). 
              <strong>HR là người trực tiếp xem video</strong>, chấm điểm từng câu hỏi từ 1 - 10, đưa ra nhận xét chung và quyết định ứng viên đạt hay không đạt qua vòng.
            </p>
          </div>

        </div>
      </div>
    </div>
  );
}
