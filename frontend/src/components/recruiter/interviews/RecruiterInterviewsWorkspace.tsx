'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Calendar,
  Clock,
  Video,
  MapPin,
  Search,
  CheckCircle2,
  AlertTriangle,
  Award,
  RotateCw,
  Briefcase,
  Loader2,
  CalendarCheck,
  MoreHorizontal,
} from 'lucide-react';
import { format, isSameDay, parseISO } from 'date-fns';
import { vi } from 'date-fns/locale/vi';
import { toast } from 'sonner';
import {
  type InterviewData,
  getInterviews,
  getInterviewDetail,
  updateInterview,
  interviewTypeLabels,
  interviewStatusLabels,
} from '@/lib/interview-api';
import { getRecruiterJobs, type JobPostingData } from '@/lib/recruiter-api';
import { ScheduleInterviewModal } from './ScheduleInterviewModal';
import { InterviewFeedbackModal } from './InterviewFeedbackModal';
import { recruiterInterviewState } from './recruiter-interview-state';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

const primaryActionClass = 'inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50';
const secondaryActionClass = 'inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50';
const roundStatusLabels: Partial<Record<NonNullable<InterviewData['round']>['status'], string>> = {
  NO_SHOW: 'Vắng mặt',
  EXPIRED: 'Đã hết hạn',
  PASSED: 'Đã qua vòng',
  FAILED: 'Chưa qua vòng',
  CANCELLED: 'Đã hủy',
};

interface RecruiterInterviewsWorkspaceProps {
  token: string;
  interviewId?: string | null;
  onShowAll?: () => void;
}

type FilterTab = 'ALL' | 'TODAY' | 'UPCOMING' | 'RESCHEDULE_REQUESTED' | 'NEEDS_RESULT' | 'NO_SHOW' | 'COMPLETED' | 'CANCELLED';

export function RecruiterInterviewsWorkspace({ token, interviewId, onShowAll }: RecruiterInterviewsWorkspaceProps) {
  const [interviews, setInterviews] = useState<InterviewData[]>([]);
  const [jobsList, setJobsList] = useState<JobPostingData[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [activeFilterTab, setActiveFilterTab] = useState<FilterTab>('ALL');

  // Modals state
  const [selectedInterviewForEdit, setSelectedInterviewForEdit] = useState<InterviewData | null>(null);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [selectedInterviewForFeedback, setSelectedInterviewForFeedback] = useState<InterviewData | null>(null);
  const [interviewToCancel, setInterviewToCancel] = useState<InterviewData | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [acceptingSlotId, setAcceptingSlotId] = useState<string | null>(null);
  const [expandedInterviewId, setExpandedInterviewId] = useState(interviewId ?? null);
  const [meetingLinkInterviewId, setMeetingLinkInterviewId] = useState<string | null>(null);
  const [savingMeetingLink, setSavingMeetingLink] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const editSchedule = (item: InterviewData) => {
    setSelectedInterviewForEdit(item);
    setIsScheduleModalOpen(true);
  };

  const saveMeetingLink = async (event: React.FormEvent<HTMLFormElement>, item: InterviewData) => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get('meetingLink') ?? '').trim();
    if (!/^https?:\/\//i.test(value)) {
      toast.error('Liên kết phòng họp phải bắt đầu bằng https:// hoặc http://.');
      return;
    }
    setSavingMeetingLink(true);
    try {
      await updateInterview(token, item.id, { locationOrLink: value });
      toast.success('Đã cập nhật liên kết phòng họp.');
      setMeetingLinkInterviewId(null);
      await fetchInterviewsData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể cập nhật liên kết phòng họp.');
    } finally {
      setSavingMeetingLink(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!interviewToCancel) return;
    setCancelling(true);
    try {
      await updateInterview(token, interviewToCancel.id, {
        status: 'CANCELLED',
      });
      toast.success('Đã hủy lịch phỏng vấn thành công.');
      setInterviewToCancel(null);
      await fetchInterviewsData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể hủy lịch phỏng vấn');
    } finally {
      setCancelling(false);
    }
  };

  const fetchInterviewsData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setLoadError(false);
    try {
      const data = interviewId
        ? [await getInterviewDetail(token, interviewId)]
        : (await getInterviews(token, { limit: 100 })).data;
      setInterviews(data);
    } catch (err) {
      console.error('Failed to load recruiter interviews:', err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [token, interviewId]);

  useEffect(() => {
    fetchInterviewsData();
  }, [fetchInterviewsData]);

  useEffect(() => {
    if (!token || interviewId) return;
    let active = true;
    getRecruiterJobs(token, { limit: 50 })
      .then(({ data }) => { if (active) setJobsList(data); })
      .catch((error: unknown) => console.error('Không thể tải bộ lọc tin tuyển dụng', error));
    return () => { active = false; };
  }, [token, interviewId]);

  // Handle 1-click acceptance of candidate proposed slot
  const handleAcceptProposedSlot = async (interview: InterviewData, slotIso: string) => {
    const slotKey = `${interview.id}-${slotIso}`;
    setAcceptingSlotId(slotKey);
    try {
      await updateInterview(token, interview.id, {
        scheduledAt: slotIso,
        status: 'SCHEDULED',
        candidateResponse: 'ACCEPTED',
      });
      toast.success(
        `Đã chấp nhận khung giờ ${format(new Date(slotIso), 'HH:mm dd/MM/yyyy')} và chốt lịch phỏng vấn!`,
      );
      await fetchInterviewsData();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không thể cập nhật lịch phỏng vấn',
      );
    } finally {
      setAcceptingSlotId(null);
    }
  };

  // Stats calculation
  const stats = useMemo(() => {
    let todayCount = 0;
    let upcomingCount = 0;
    let rescheduleRequestedCount = 0;
    let noShowCount = 0;
    let needsResultCount = 0;
    let completedCount = 0;

    interviews.forEach((item) => {
      const date = parseISO(item.scheduledAt);
      const state = recruiterInterviewState(item, now);
      if (state.noShow) {
        noShowCount++;
      }
      if (state.needsResult || state.unconfirmed) {
        needsResultCount++;
      } else if (item.status === 'COMPLETED') {
        completedCount++;
      } else if (state.reschedule) {
        rescheduleRequestedCount++;
      }

      if (state.active && isSameDay(date, now)) {
        todayCount++;
      } else if (state.active && date.getTime() > now) {
        upcomingCount++;
      }
    });

    return { todayCount, upcomingCount, rescheduleRequestedCount, noShowCount, completedCount, needsResultCount };
  }, [interviews, now]);

  // Filtered & sorted interviews
  const filteredInterviews = useMemo(() => {
    return interviews
      .filter((item) => {
        // Job filter
        if (selectedJobId && item.application?.job?.id !== selectedJobId) {
          return false;
        }

        // Type filter
        if (selectedType !== 'ALL' && item.type !== selectedType) {
          return false;
        }

        // Tab filter
        const date = parseISO(item.scheduledAt);
        const state = recruiterInterviewState(item, now);
        if (activeFilterTab === 'TODAY') {
          if (!state.active || !isSameDay(date, now)) return false;
        } else if (activeFilterTab === 'UPCOMING') {
          if (!state.active || isSameDay(date, now) || date.getTime() <= now) return false;
        } else if (activeFilterTab === 'RESCHEDULE_REQUESTED') {
          if (!state.reschedule) return false;
        } else if (activeFilterTab === 'NEEDS_RESULT') {
          if (!state.needsResult && !state.unconfirmed) return false;
        } else if (activeFilterTab === 'NO_SHOW') {
          if (item.round?.status !== 'NO_SHOW') return false;
        } else if (activeFilterTab === 'COMPLETED') {
          if (item.status !== 'COMPLETED' || state.needsResult) return false;
        } else if (activeFilterTab === 'CANCELLED') {
          if (item.status !== 'CANCELLED') return false;
        }

        // Search query
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const candidateName = item.application?.candidate?.fullName?.toLowerCase() || '';
          const candidateEmail = item.application?.candidate?.email?.toLowerCase() || '';
          const jobTitle = item.application?.job?.title?.toLowerCase() || '';
          const title = item.title?.toLowerCase() || '';
          return (
            candidateName.includes(q) ||
            candidateEmail.includes(q) ||
            jobTitle.includes(q) ||
            title.includes(q)
          );
        }

        return true;
      })
      .sort((a, b) => {
        // Priority: Reschedule requests first, then today's interviews, then upcoming by date
        const isRescheduleA = a.candidateResponse === 'RESCHEDULE_REQUESTED';
        const isRescheduleB = b.candidateResponse === 'RESCHEDULE_REQUESTED';
        if (isRescheduleA && !isRescheduleB) return -1;
        if (!isRescheduleA && isRescheduleB) return 1;

        const dateA = new Date(a.scheduledAt).getTime();
        const dateB = new Date(b.scheduledAt).getTime();
        return dateA - dateB;
      });
  }, [interviews, selectedJobId, selectedType, activeFilterTab, searchQuery, now]);

  return (
    <div className="space-y-6">
      {/* 1. Header & Overview Stats */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="p-2.5 rounded-xl bg-[#EFF6FF] text-[#2563EB] border border-blue-200">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-[#1F2937] tracking-tight">
                Quản Lý Lịch Phỏng Vấn Tuyển Dụng
              </h2>
              <p className="text-xs text-slate-500 font-medium">
                Theo dõi, xử lý dời lịch, vào phòng họp Online và chấm điểm đánh giá ứng viên
              </p>
            </div>
          </div>
        </div>

        {/* Quick Refresh Button */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={fetchInterviewsData}
            disabled={loading}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-all disabled:opacity-50"
          >
            <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#2563EB]' : ''}`} />
            Làm mới
          </button>
        </div>
      </div>

      {!interviewId && (
        <>
      {/* 2. Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Today */}
        <div
          onClick={() => setActiveFilterTab('TODAY')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-sm ${
            activeFilterTab === 'TODAY'
              ? 'bg-blue-50/90 border-[#2563EB] ring-2 ring-[#2563EB]/20'
              : 'bg-white border-slate-200 hover:border-blue-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold">
            <span className="uppercase tracking-wider">Hôm nay</span>
            <div className="p-1.5 rounded-lg bg-blue-100 text-[#2563EB]">
              <CalendarCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-[#2563EB]">
              {stats.todayCount}
            </span>
            <span className="text-[11px] font-bold text-slate-400">Buổi phỏng vấn</span>
          </div>
        </div>

        {/* Card 2: Upcoming */}
        <div
          onClick={() => setActiveFilterTab('UPCOMING')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-sm ${
            activeFilterTab === 'UPCOMING'
              ? 'bg-purple-50/90 border-purple-600 ring-2 ring-purple-600/20'
              : 'bg-white border-slate-200 hover:border-purple-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold">
            <span className="uppercase tracking-wider">Sắp diễn ra</span>
            <div className="p-1.5 rounded-lg bg-purple-100 text-purple-600">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-purple-700">
              {stats.upcomingCount}
            </span>
            <span className="text-[11px] font-bold text-slate-400">Buổi phỏng vấn</span>
          </div>
        </div>

        {/* Card 3: Reschedule Requested */}
        <div
          onClick={() => setActiveFilterTab('RESCHEDULE_REQUESTED')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-sm ${
            activeFilterTab === 'RESCHEDULE_REQUESTED'
              ? 'bg-orange-50/90 border-orange-500 ring-2 ring-orange-500/20'
              : stats.rescheduleRequestedCount > 0
              ? 'bg-orange-50/40 border-orange-200 hover:border-orange-300'
              : 'bg-white border-slate-200 hover:border-orange-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold">
            <span className="uppercase tracking-wider text-orange-900">Ứng viên xin dời lịch</span>
            <div className="p-1.5 rounded-lg bg-orange-100 text-orange-600">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-orange-600">
              {stats.rescheduleRequestedCount}
            </span>
            <span className="text-[11px] font-bold text-orange-700">Cần phê duyệt</span>
          </div>
        </div>

        {/* Card 4: Completed */}
        <div
          onClick={() => setActiveFilterTab('COMPLETED')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-sm ${
            activeFilterTab === 'COMPLETED'
              ? 'bg-emerald-50/90 border-emerald-600 ring-2 ring-emerald-600/20'
              : 'bg-white border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold">
            <span className="uppercase tracking-wider">Đã hoàn thành</span>
            <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-emerald-700">
              {stats.completedCount}
            </span>
            <span className="text-[11px] font-bold text-slate-400">Đã xong</span>
          </div>
        </div>
      </div>

      {/* 3. Toolbar & Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        {/* Tab Filters */}
        <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-slate-100">
          <button
            type="button"
            onClick={() => setActiveFilterTab('ALL')}
            className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all ${
              activeFilterTab === 'ALL'
                ? 'bg-[#2563EB] text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Tất cả ({interviews.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveFilterTab('TODAY')}
            className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 ${
              activeFilterTab === 'TODAY'
                ? 'bg-[#2563EB] text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <span>Hôm nay</span>
            {stats.todayCount > 0 && (
              <span className="px-1.5 py-0.2 bg-blue-500 text-white rounded-full text-[10px]">
                {stats.todayCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveFilterTab('UPCOMING')}
            className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all ${
              activeFilterTab === 'UPCOMING'
                ? 'bg-[#2563EB] text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Sắp diễn ra ({stats.upcomingCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveFilterTab('RESCHEDULE_REQUESTED')}
            className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 ${
              activeFilterTab === 'RESCHEDULE_REQUESTED'
                ? 'bg-orange-600 text-white shadow-sm'
                : 'text-orange-700 bg-orange-50/80 hover:bg-orange-100'
            }`}
          >
            <span>Xin dời lịch</span>
            {stats.rescheduleRequestedCount > 0 && (
              <span className="px-1.5 py-0.2 bg-orange-700 text-white rounded-full text-[10px] animate-pulse">
                {stats.rescheduleRequestedCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveFilterTab('NO_SHOW')}
            className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 ${
              activeFilterTab === 'NO_SHOW'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-amber-800 bg-amber-50/80 hover:bg-amber-100'
            }`}
          >
            <span>Vắng mặt</span>
            {stats.noShowCount > 0 && (
              <span className="px-1.5 py-0.2 bg-amber-700 text-white rounded-full text-[10px]">
                {stats.noShowCount}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-pressed={activeFilterTab === 'NEEDS_RESULT'}
            onClick={() => setActiveFilterTab('NEEDS_RESULT')}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-bold ${
              activeFilterTab === 'NEEDS_RESULT' ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            Chờ kết quả ({stats.needsResultCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveFilterTab('COMPLETED')}
            className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all ${
              activeFilterTab === 'COMPLETED'
                ? 'bg-[#2563EB] text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Đã hoàn thành ({stats.completedCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveFilterTab('CANCELLED')}
            className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition-all ${
              activeFilterTab === 'CANCELLED'
                ? 'bg-[#2563EB] text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Đã hủy
          </button>
        </div>

        {/* Search & Selectors */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên ứng viên, email, vị trí..."
              className="w-full pl-9 pr-4 py-2 text-xs bg-[#F8FAFC] border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2563EB] text-[#1F2937]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
            {/* Job Filter */}
            <div className="flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedJobId}
                onChange={(e) => setSelectedJobId(e.target.value)}
                className="text-xs bg-[#F8FAFC] border border-slate-200 rounded-xl px-3 py-2 text-[#1F2937] font-semibold outline-none focus:border-[#2563EB] cursor-pointer max-w-[200px]"
              >
                <option value="">Tất cả bài đăng ({jobsList.length})</option>
                {jobsList.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.title}
                  </option>
                ))}
              </select>
            </div>

            {/* Type Filter */}
            <div className="flex items-center gap-1.5">
              <Video className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="text-xs bg-[#F8FAFC] border border-slate-200 rounded-xl px-3 py-2 text-[#1F2937] font-semibold outline-none focus:border-[#2563EB] cursor-pointer"
              >
                <option value="ALL">Mọi hình thức</option>
                <option value="ONLINE">Trực tuyến (Online)</option>
                <option value="OFFLINE">Trực tiếp (Offline)</option>
                <option value="TECHNICAL">Kỹ thuật (Technical)</option>
                <option value="BEHAVIORAL">Hành vi (Behavioral)</option>
              </select>
            </div>
          </div>
        </div>
      </div>

        </>
      )}

      {/* 4. Interviews List View */}
      {interviewId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-slate-700">
          <span>Đang xem một buổi phỏng vấn</span>
          <button type="button" onClick={onShowAll} className="font-semibold text-blue-700 hover:underline">
            Xem tất cả lịch
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-20 text-center flex flex-col items-center justify-center bg-white rounded-2xl border border-slate-200 shadow-sm space-y-3">
          <Loader2 className="w-8 h-8 text-[#2563EB] animate-spin" />
          <p className="text-xs font-bold text-slate-500">Đang tải lịch phỏng vấn...</p>
        </div>
      ) : loadError ? (
        <div role="status" className="space-y-2 rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-700">
          <p>{interviewId ? 'Không thể tải buổi phỏng vấn này.' : 'Không thể tải danh sách phỏng vấn.'}</p>
          <button type="button" onClick={fetchInterviewsData} className="font-semibold text-blue-700 hover:underline">Thử lại</button>
        </div>
      ) : filteredInterviews.length > 0 ? (
        <div className="space-y-4">
          {filteredInterviews.map((item) => {
            const date = parseISO(item.scheduledAt);
            const isSessionToday = isSameDay(date, now);
            const cand = item.application?.candidate;
            const job = item.application?.job;
            const state = recruiterInterviewState(item, now);
            const isRescheduleRequested = state.reschedule;
            const expanded = expandedInterviewId === item.id;
            const editingMeetingLink = state.needsMeetingLink && meetingLinkInterviewId === item.id;
            const roundLabel = item.round && roundStatusLabels[item.round.status];
            let statusLabel = roundLabel || interviewStatusLabels[item.status];
            if (state.reschedule) statusLabel = 'Chờ HR xử lý đề xuất dời lịch';
            if (state.needsResult) {
              statusLabel = state.awaitingReview ? 'Chờ HR hoàn tất đánh giá' : 'Đã qua giờ hẹn · Chưa ghi nhận kết quả';
            }
            if (state.unconfirmed) {
              statusLabel = 'Đã qua giờ hẹn · Ứng viên chưa xác nhận tham gia';
            }
            const responseLabel = item.candidateResponse === 'ACCEPTED'
              ? 'Ứng viên đã xác nhận'
              : item.candidateResponse === 'DECLINED'
                ? 'Ứng viên đã từ chối'
                : 'Chờ ứng viên xác nhận';
            const toggleDetails = () => setExpandedInterviewId(expanded ? null : item.id);

            return (
              <div
                key={item.id}
                className={`p-5 rounded-2xl border transition-all space-y-4 shadow-sm ${
                  isRescheduleRequested
                    ? 'bg-orange-50/30 border-orange-300 ring-1 ring-orange-300'
                    : isSessionToday && state.active
                    ? 'bg-gradient-to-r from-blue-50/50 to-white border-[#2563EB] ring-1 ring-blue-200'
                    : 'bg-white border-slate-200 hover:border-blue-300'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
                      <Clock aria-hidden="true" className="size-4 text-blue-600" />
                      <time dateTime={item.scheduledAt}>{format(date, 'HH:mm · EEEE, dd/MM/yyyy', { locale: vi })}</time>
                      <span className="font-normal text-slate-600">{item.durationMinutes} phút</span>
                      {isSessionToday && state.active && <span className="text-blue-700">Hôm nay</span>}
                    </div>
                    <h3 className="mt-2 break-words text-sm font-bold text-slate-950">{cand?.fullName || 'Ứng viên'}</h3>
                    <p className="mt-0.5 break-words text-sm text-slate-700">{job?.title || item.title}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <span className={'rounded-full border px-2.5 py-1 text-xs font-semibold ' + (
                      state.reschedule || state.needsResult || state.unconfirmed || state.noShow
                        ? 'border-amber-200 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    )}>{statusLabel}</span>
                    {(state.active || item.candidateResponse === 'DECLINED') && (
                      <span className="text-xs font-medium text-slate-600">{responseLabel}</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <span>{interviewTypeLabels[item.type]}</span>
                    {state.needsMeetingLink ? (
                      <span className="font-semibold text-amber-800">Thiếu liên kết phòng họp</span>
                    ) : item.locationOrLink && !state.meetingUrl ? (
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
                        <span className="break-all">{item.locationOrLink}</span>
                      </span>
                    ) : null}
                    {item.score != null && <span className="font-semibold text-emerald-800">Điểm {Number(item.score)}/100</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {state.needsMeetingLink ? (
                      <button type="button" className={primaryActionClass} aria-expanded={editingMeetingLink}
                        onClick={() => setMeetingLinkInterviewId(editingMeetingLink ? null : item.id)}>
                        {editingMeetingLink ? 'Đóng ô nhập link' : 'Thêm link họp'}
                      </button>
                    ) : state.needsResult ? (
                      <button type="button" className={primaryActionClass} onClick={() => setSelectedInterviewForFeedback(item)}>
                        <Award aria-hidden="true" className="size-3.5" />
                        {state.awaitingReview ? 'Hoàn tất đánh giá' : 'Ghi nhận kết quả'}
                      </button>
                    ) : state.unconfirmed ? (
                      // Without the candidate's acceptance there is nothing to score;
                      // the modal only offers "vắng mặt" in this case.
                      <button type="button" className={primaryActionClass} onClick={() => setSelectedInterviewForFeedback(item)}>
                        Đánh dấu vắng mặt
                      </button>
                    ) : state.canJoin ? (
                      <a href={state.meetingUrl} target="_blank" rel="noreferrer" className={primaryActionClass}>
                        <Video aria-hidden="true" className="size-3.5" /> Vào phòng họp
                      </a>
                    ) : (
                      <button type="button" aria-expanded={expanded} onClick={toggleDetails}
                        className={state.reschedule ? primaryActionClass : secondaryActionClass}>
                        {expanded ? 'Thu gọn' : state.reschedule ? 'Xem đề xuất' : state.active ? 'Xem lịch hẹn' : 'Xem chi tiết'}
                      </button>
                    )}
                    {!state.closed && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button type="button" className={secondaryActionClass} aria-label={'Thao tác cho ' + item.title}>
                            <MoreHorizontal aria-hidden="true" className="size-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {(state.needsMeetingLink || state.needsResult || state.canJoin) && (
                            <DropdownMenuItem onSelect={toggleDetails}>{expanded ? 'Thu gọn chi tiết' : 'Xem chi tiết'}</DropdownMenuItem>
                          )}
                          {(state.active || state.reschedule || state.noShow || state.unconfirmed) && (
                            <>
                              <DropdownMenuItem onSelect={() => editSchedule(item)}>Đổi lịch</DropdownMenuItem>
                              <DropdownMenuItem className="text-rose-700" onSelect={() => setInterviewToCancel(item)}>Hủy lịch</DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </div>

                {editingMeetingLink && (
                  <form className="flex flex-wrap items-end gap-2 rounded-xl bg-slate-50 p-3" onSubmit={(event) => void saveMeetingLink(event, item)}>
                    <label className="min-w-0 flex-1 text-xs font-semibold text-slate-700">
                      Liên kết phòng họp
                      <input type="url" name="meetingLink" required placeholder="https://meet.google.com/…"
                        className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal" />
                    </label>
                    <button type="submit" className={primaryActionClass} disabled={savingMeetingLink}>
                      {savingMeetingLink ? 'Đang lưu…' : 'Lưu link'}
                    </button>
                  </form>
                )}

                {expanded && (
                  <div className="space-y-1 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs text-slate-700">
                    <p className="font-semibold">{item.title}</p>
                    {cand?.email && <p>{cand.email}</p>}
                    {cand?.phone && <p>{cand.phone}</p>}
                    {state.meetingUrl && state.active && (
                      <a href={state.meetingUrl} target="_blank" rel="noreferrer" className="font-semibold text-blue-700 underline">Mở liên kết phòng họp</a>
                    )}
                    {item.interviewerNotes && <p><strong>Nhận xét của HR</strong> · {item.interviewerNotes}</p>}
                  </div>
                )}

                {/* Reschedule Requested Alert Box */}
                {isRescheduleRequested && expanded && (
                  <div className="rounded-xl bg-orange-50 p-4 border border-orange-200 text-xs text-orange-950 space-y-3">
                    <div className="font-bold flex items-center justify-between text-orange-900">
                      <span className="flex items-center gap-2 text-sm">
                        <AlertTriangle className="w-4 h-4 text-orange-600" /> Ứng viên xin dời lịch phỏng vấn
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedInterviewForEdit(item);
                          setIsScheduleModalOpen(true);
                        }}
                        className="text-xs font-bold text-[#2563EB] hover:underline"
                      >
                        Tùy chỉnh lịch khác ↗
                      </button>
                    </div>

                    {item.candidateNotes && (
                      <p className="text-xs text-orange-800 bg-white/80 p-2.5 rounded-lg border border-orange-100 italic">
                        <span className="font-semibold not-italic">Lý do từ ứng viên:</span> &ldquo;{item.candidateNotes}&rdquo;
                      </p>
                    )}

                    {item.proposedSlots && Array.isArray(item.proposedSlots) && item.proposedSlots.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <span className="text-xs font-bold text-orange-900 block">
                          Khung giờ ứng viên rảnh (Duyệt nhanh 1 slot):
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {item.proposedSlots.map((slotIso: string) => {
                            const isAccepting = acceptingSlotId === `${item.id}-${slotIso}`;
                            return (
                              <div
                                key={slotIso}
                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-orange-200 shadow-2xs"
                              >
                                <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                                  <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
                                  {format(new Date(slotIso), 'HH:mm · EEEE, dd/MM/yyyy', { locale: vi })}
                                </span>
                                <button
                                  type="button"
                                  disabled={acceptingSlotId !== null || Date.parse(slotIso) <= now}
                                  onClick={() => handleAcceptProposedSlot(item, slotIso)}
                                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold shadow-2xs active:scale-95 transition disabled:opacity-50"
                                >
                                  {isAccepting ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="w-3 h-3" />
                                  )}
                                  Chấp nhận
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* No-Show Notice */}
                {state.noShow && !state.closed && !isRescheduleRequested && expanded && (
                  <div className="rounded-xl bg-amber-50 p-3.5 border border-amber-200 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        Ứng viên được đánh dấu <strong>Vắng mặt (No-Show)</strong>. Hệ thống cho phép ứng viên 24 giờ để gửi đề xuất dời lịch. Sau 24 giờ không phản hồi, hồ sơ sẽ tự động đóng.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedInterviewForEdit(item);
                        setIsScheduleModalOpen(true);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-200/70 hover:bg-amber-200 text-amber-950 text-xs font-bold shrink-0 transition text-center"
                    >
                      Đổi lịch chủ động
                    </button>
                  </div>
                )}

              </div>
            );
          })}
        </div>
      ) : (
        <div className="py-16 text-center bg-white rounded-2xl border border-dashed border-slate-200 space-y-2">
          <Calendar className="w-10 h-10 mx-auto text-slate-300 stroke-1" />
          <h4 className="text-sm font-bold text-[#1F2937]">Không tìm thấy buổi phỏng vấn nào</h4>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {searchQuery || selectedJobId || activeFilterTab !== 'ALL'
              ? 'Không có kết quả khớp với bộ lọc hiện tại. Hãy thử thay đổi từ khóa hoặc bộ lọc.'
              : 'Chưa có buổi phỏng vấn nào được lên lịch cho các bài tuyển dụng của bạn.'}
          </p>
        </div>
      )}

      {/* Schedule / Edit Interview Modal */}
      {isScheduleModalOpen && selectedInterviewForEdit && (
        <ScheduleInterviewModal
          isOpen={isScheduleModalOpen}
          onClose={() => {
            setIsScheduleModalOpen(false);
            setSelectedInterviewForEdit(null);
          }}
          token={token}
          applicationId={selectedInterviewForEdit.applicationId}
          candidateName={selectedInterviewForEdit.application?.candidate?.fullName || 'Ứng viên'}
          jobTitle={selectedInterviewForEdit.application?.job?.title || 'Công việc'}
          interviewToEdit={selectedInterviewForEdit}
          onSuccess={fetchInterviewsData}
        />
      )}

      {/* Feedback Modal */}
      {selectedInterviewForFeedback && (
        <InterviewFeedbackModal
          isOpen={!!selectedInterviewForFeedback}
          onClose={() => setSelectedInterviewForFeedback(null)}
          token={token}
          interview={selectedInterviewForFeedback}
          candidateName={selectedInterviewForFeedback.application?.candidate?.fullName || 'Ứng viên'}
          onSuccess={fetchInterviewsData}
        />
      )}

      {/* Cancel Interview Confirmation Modal */}
      {interviewToCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-slate-100 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-100">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#1F2937]">Xác nhận hủy phỏng vấn</h3>
                <p className="text-xs text-slate-500">Thao tác này sẽ hủy lịch hẹn và gửi thông báo tới ứng viên.</p>
              </div>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
              <div className="font-semibold text-slate-800">{interviewToCancel.title}</div>
              <div className="text-slate-600">
                Ứng viên: <span className="font-medium text-slate-900">{interviewToCancel.application?.candidate?.fullName || 'Ứng viên'}</span>
              </div>
              <div className="text-slate-600">
                Thời gian: <span className="font-medium text-slate-900">{new Date(interviewToCancel.scheduledAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setInterviewToCancel(null)}
                disabled={cancelling}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all disabled:opacity-50"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={handleConfirmCancel}
                disabled={cancelling}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs transition-all disabled:opacity-50"
              >
                {cancelling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>Xác nhận hủy</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
