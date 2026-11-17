'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  BriefcaseBusiness,
  ArrowRight,
  ChevronLeft,
  Search,
  Sparkles,
  FileCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { CandidateApplicationItem } from '@/lib/candidate-api';
import {
  ApplicationMasterList,
  type FilterCategory,
  type SortOption,
} from './ApplicationMasterList';
import { ApplicationDetailCanvas } from './ApplicationDetailCanvas';

interface ApplicationsWorkspaceProps {
  initialApplications: CandidateApplicationItem[];
  initialMeta: { total: number; page: number; limit: number; totalPages: number };
  initialSelectedId?: string;
  token: string;
  now: number;
}

export function ApplicationsWorkspace({
  initialApplications,
  initialMeta,
  initialSelectedId,
  token,
  now,
}: ApplicationsWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Find initial selected application
  const defaultSelectedId =
    initialSelectedId && initialApplications.some((a) => a.id === initialSelectedId)
      ? initialSelectedId
      : initialApplications[0]?.id ?? null;

  const [selectedId, setSelectedId] = useState<string | null>(defaultSelectedId);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterCategory>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('NEWEST');
  const [mobileView, setMobileView] = useState<'LIST' | 'DETAIL'>('LIST');

  // Sync when initial applications change
  useEffect(() => {
    if (initialSelectedId && initialApplications.some((a) => a.id === initialSelectedId)) {
      setSelectedId(initialSelectedId);
      setMobileView('DETAIL');
    } else if (!selectedId && initialApplications.length > 0) {
      setSelectedId(initialApplications[0].id);
    }
  }, [initialSelectedId, initialApplications]);

  const selectedApplication = initialApplications.find((app) => app.id === selectedId) ?? null;

  const handleSelect = (id: string) => {
    setSelectedId(id);
    setMobileView('DETAIL');

    // Update URL query param shallowly without full page reload
    const currentParams = new URLSearchParams(searchParams?.toString() ?? '');
    currentParams.set('applicationId', id);
    router.replace(`/candidate/applications?${currentParams.toString()}`, { scroll: false });
  };

  const handleBackToList = () => {
    setMobileView('LIST');
  };

  if (initialApplications.length === 0) {
    return (
      <section className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center shadow-xs">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#2563EB]">
          <BriefcaseBusiness className="size-7" strokeWidth={1.6} />
        </div>
        <h2 className="mt-4 text-lg font-extrabold text-[#1F2937]">Chưa có đơn ứng tuyển nào</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
          Khám phá các vị trí việc làm phù hợp và nộp hồ sơ để bắt đầu hành trình sự nghiệp của bạn.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button asChild className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold">
            <Link href="/candidate">
              Tìm việc làm ngay
              <ArrowRight className="ml-1.5 size-4" />
            </Link>
          </Button>
          <Button asChild variant="outline" className="border-slate-200 font-semibold">
            <Link href="/candidate/contracts">
              <FileCheck className="mr-1.5 size-4 text-[#2563EB]" />
              Xem hợp đồng đã ký
            </Link>
          </Button>
        </div>
      </section>
    );
  }

  return (
    <div className="mt-6">
      {/* Mobile Back Button when inspecting detail */}
      <div className="lg:hidden mb-4">
        {mobileView === 'DETAIL' && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleBackToList}
            className="flex items-center gap-1.5 border-slate-200 text-slate-700 font-semibold hover:bg-slate-50"
          >
            <ChevronLeft className="size-4" />
            Quay lại danh sách đơn ({initialApplications.length})
          </Button>
        )}
      </div>

      {/* Main Workspace Layout */}
      <div className="grid grid-cols-12 gap-6 items-start">
        {/* Left Switcher Rail (380px Desktop / Full Width Mobile) */}
        <div
          className={`col-span-12 lg:col-span-4 xl:col-span-4 h-[750px] sticky top-24 ${
            mobileView === 'DETAIL' ? 'hidden lg:block' : 'block'
          }`}
        >
          <ApplicationMasterList
            applications={initialApplications}
            selectedId={selectedId}
            onSelect={handleSelect}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            activeFilter={activeFilter}
            onFilterChange={setActiveFilter}
            sortBy={sortBy}
            onSortChange={setSortBy}
          />
        </div>

        {/* Right Detail Canvas (Flex-1 Desktop / Full Width Mobile) */}
        <div
          className={`col-span-12 lg:col-span-8 xl:col-span-8 ${
            mobileView === 'LIST' ? 'hidden lg:block' : 'block'
          }`}
        >
          {selectedApplication ? (
            <ApplicationDetailCanvas
              application={selectedApplication}
              token={token}
              now={now}
            />
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
              <p className="text-sm font-semibold">Vui lòng chọn một đơn ứng tuyển từ danh sách</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
