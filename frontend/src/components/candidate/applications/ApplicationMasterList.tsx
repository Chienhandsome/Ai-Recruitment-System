'use client';

import React, { useMemo } from 'react';
import {
  Search,
  X,
  Building2,
  MapPin,
  Calendar,
  Briefcase,
  ChevronRight,
  Sparkles,
  ArrowUpDown,
  Clock,
} from 'lucide-react';
import type { CandidateApplicationItem } from '@/lib/candidate-api';
import { applicationStageLabels, applicationStageStyles } from '@/lib/application-stage';

export type FilterCategory = 'ALL' | 'ACTIVE' | 'INTERVIEW' | 'OFFER_HIRED' | 'CLOSED';
export type SortOption = 'NEWEST' | 'RECENT_UPDATE';

interface ApplicationMasterListProps {
  applications: CandidateApplicationItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  activeFilter: FilterCategory;
  onFilterChange: (val: FilterCategory) => void;
  sortBy: SortOption;
  onSortChange: (val: SortOption) => void;
}

export function ApplicationMasterList({
  applications,
  selectedId,
  onSelect,
  searchQuery,
  onSearchChange,
  activeFilter,
  onFilterChange,
  sortBy,
  onSortChange,
}: ApplicationMasterListProps) {
  // Counts per tab category
  const counts = useMemo(() => {
    let all = applications.length;
    let active = 0;
    let interview = 0;
    let offerHired = 0;
    let closed = 0;

    applications.forEach((app) => {
      const stage = app.currentStage;
      if (stage === 'RECEIVED' || stage === 'SCREENING' || stage === 'SHORTLISTED') active++;
      else if (stage === 'INTERVIEW_SCHEDULED' || stage === 'INTERVIEWED') interview++;
      else if (stage === 'OFFERED' || stage === 'HIRED') offerHired++;
      else if (stage === 'REJECTED' || stage === 'WITHDRAWN') closed++;
    });

    return { all, active, interview, offerHired, closed };
  }, [applications]);

  // Filtered & Sorted items
  const filteredApplications = useMemo(() => {
    let list = applications;

    // Filter by tab
    if (activeFilter === 'ACTIVE') {
      list = list.filter((app) =>
        ['RECEIVED', 'SCREENING', 'SHORTLISTED'].includes(app.currentStage),
      );
    } else if (activeFilter === 'INTERVIEW') {
      list = list.filter((app) =>
        ['INTERVIEW_SCHEDULED', 'INTERVIEWED'].includes(app.currentStage),
      );
    } else if (activeFilter === 'OFFER_HIRED') {
      list = list.filter((app) => ['OFFERED', 'HIRED'].includes(app.currentStage));
    } else if (activeFilter === 'CLOSED') {
      list = list.filter((app) => ['REJECTED', 'WITHDRAWN'].includes(app.currentStage));
    }

    // Filter by search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (app) =>
          app.job.title.toLowerCase().includes(q) ||
          app.job.company?.name.toLowerCase().includes(q) ||
          (app.job.location && app.job.location.toLowerCase().includes(q)),
      );
    }

    // Sort
    return [...list].sort((a, b) => {
      if (sortBy === 'RECENT_UPDATE') {
        const timeA = new Date(a.updatedAt || a.appliedAt).getTime();
        const timeB = new Date(b.updatedAt || b.appliedAt).getTime();
        return timeB - timeA;
      }
      // NEWEST appliedAt default
      return new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime();
    });
  }, [applications, activeFilter, searchQuery, sortBy]);

  const filterTabs: Array<{ id: FilterCategory; label: string; count: number }> = [
    { id: 'ALL', label: 'Tất cả', count: counts.all },
    { id: 'ACTIVE', label: 'Đang xử lý', count: counts.active },
    { id: 'INTERVIEW', label: 'Phỏng vấn', count: counts.interview },
    { id: 'OFFER_HIRED', label: 'Đề nghị & HĐ', count: counts.offerHired },
    { id: 'CLOSED', label: 'Đã đóng', count: counts.closed },
  ];

  return (
    <aside className="flex flex-col h-full bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
      {/* Top Search & Controls Area */}
      <div className="p-3.5 border-b border-slate-100 space-y-3 bg-slate-50/50">
        {/* Search Input */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
          <input
            type="text"
            placeholder="Tìm theo vị trí, công ty..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full h-9 pl-9 pr-8 text-xs bg-white rounded-xl border border-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {/* Filter Tabs (Horizontal Scrollable) */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
          {filterTabs.map((tab) => {
            const isActive = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onFilterChange(tab.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'bg-white text-slate-600 hover:bg-slate-100/80 border border-slate-200/70'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Sort & Count Header */}
        <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
          <span>{filteredApplications.length} hồ sơ hiển thị</span>
          <div className="flex items-center gap-1">
            <ArrowUpDown className="size-3 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as SortOption)}
              className="bg-transparent font-medium text-slate-700 hover:text-[#2563EB] cursor-pointer focus:outline-none"
            >
              <option value="NEWEST">Mới ứng tuyển</option>
              <option value="RECENT_UPDATE">Cập nhật gần nhất</option>
            </select>
          </div>
        </div>
      </div>

      {/* Application Cards List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2 space-y-1.5">
        {filteredApplications.length === 0 ? (
          <div className="p-8 text-center text-slate-500">
            <Briefcase className="size-8 mx-auto text-slate-300 stroke-[1.5]" />
            <p className="mt-2 text-xs font-semibold text-slate-700">Không tìm thấy đơn phù hợp</p>
            <p className="mt-1 text-[11px] text-slate-400">
              {searchQuery
                ? 'Thử tìm kiếm với từ khóa khác'
                : 'Chưa có hồ sơ nào trong mục này.'}
            </p>
          </div>
        ) : (
          filteredApplications.map((app) => {
            const isSelected = selectedId === app.id;
            const unread = app.hasUnreadUpdate;

            // Generate Next Action Teaser
            let nextActionTeaser = null;
            if (app.currentStage === 'INTERVIEW_SCHEDULED') {
              const activeInterview = app.interviews?.find(
                (i) => i.status !== 'CANCELLED' && i.candidateResponse !== 'DECLINED',
              );
              if (activeInterview?.scheduledAt) {
                const dateStr = new Date(activeInterview.scheduledAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh',
                  hour: '2-digit',
                  minute: '2-digit',
                  day: '2-digit',
                  month: '2-digit',
                });
                nextActionTeaser = (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2563EB]">
                    <Clock className="size-3" /> Phỏng vấn: {dateStr}
                  </span>
                );
              } else {
                nextActionTeaser = (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700">
                    <Clock className="size-3" /> Chờ xếp lịch phỏng vấn
                  </span>
                );
              }
            } else if (app.currentStage === 'OFFERED') {
              if (app.offer?.status === 'ACCEPTED') {
                nextActionTeaser = (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                    <Sparkles className="size-3 text-emerald-500" /> Đã nhận offer · Bước hợp đồng
                  </span>
                );
              } else {
                nextActionTeaser = (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700">
                    <Sparkles className="size-3 text-amber-500" /> Có thư mời nhận việc
                  </span>
                );
              }
            } else if (app.currentStage === 'HIRED') {
              nextActionTeaser = (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                  🎉 Tuyển dụng thành công
                </span>
              );
            }

            return (
              <div
                key={app.id}
                onClick={() => onSelect(app.id)}
                className={`relative group rounded-xl p-3 cursor-pointer transition-all border ${
                  isSelected
                    ? 'bg-[#EFF6FF] border-[#2563EB] shadow-xs ring-1 ring-[#2563EB]/20'
                    : 'bg-white border-slate-200/80 hover:border-blue-200 hover:bg-slate-50/70'
                }`}
              >
                {/* Left Accent Bar for Unread Updates */}
                {unread && (
                  <div className="absolute left-0 top-2 bottom-2 w-1 bg-[#2563EB] rounded-r-md" />
                )}

                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {/* Job Title */}
                    <h3
                      className={`text-xs font-bold leading-snug truncate transition-colors ${
                        isSelected ? 'text-[#2563EB]' : 'text-[#1F2937] group-hover:text-[#2563EB]'
                      }`}
                    >
                      {app.job.title}
                    </h3>

                    {/* Company & Location */}
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 truncate">
                      <span className="flex items-center gap-1 truncate font-medium text-slate-700">
                        <Building2 className="size-3 text-slate-400 shrink-0" />
                        <span className="truncate">{app.job.company?.name ?? 'Nhà tuyển dụng'}</span>
                      </span>
                      {app.job.location && (
                        <span className="flex items-center gap-0.5 truncate text-slate-400">
                          <span>•</span>
                          <span className="truncate">{app.job.location}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Stage Badge */}
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                      app.currentStage === 'OFFERED' && app.offer?.status === 'ACCEPTED'
                        ? 'border-blue-300 bg-blue-50 text-blue-700'
                        : applicationStageStyles[app.currentStage]
                    }`}
                  >
                    {app.currentStage === 'OFFERED' && app.offer?.status === 'ACCEPTED'
                      ? 'Đã nhận offer'
                      : applicationStageLabels[app.currentStage]}
                  </span>
                </div>

                {/* Next Action or Date Footer */}
                <div className="mt-2.5 pt-2 border-t border-slate-100/80 flex items-center justify-between text-[11px]">
                  {nextActionTeaser ? (
                    nextActionTeaser
                  ) : (
                    <span className="flex items-center gap-1 text-slate-400">
                      <Calendar className="size-3" />
                      Nộp {new Date(app.appliedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                    </span>
                  )}

                  {unread && (
                    <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.2 rounded-full border border-rose-200">
                      <span className="size-1.5 rounded-full bg-rose-500 animate-pulse" />
                      Mới
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
