'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  MapPin,
  Calendar,
  ExternalLink,
  FileText,
  Clock,
  Sparkles,
  History,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
  Award,
  ChevronRight,
  Eye,
  FileCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { CandidateApplicationItem } from '@/lib/candidate-api';
import { applicationStageLabels, applicationStageStyles } from '@/lib/application-stage';
import { ApplicationStepperProgress } from './ApplicationStepperProgress';
import { CandidateApplicationInterviews } from '@/components/candidate/CandidateApplicationInterviews';
import { CandidateOfferCard } from '@/components/candidate/offers/CandidateOfferCard';
import { CandidateWithdrawModal } from '@/components/candidate/CandidateWithdrawModal';
import { CandidatePremiumActions } from '@/components/candidate/CandidatePremiumActions';

interface ApplicationDetailCanvasProps {
  application: CandidateApplicationItem;
  token: string;
  now: number;
}

export function ApplicationDetailCanvas({
  application,
  token,
  now,
}: ApplicationDetailCanvasProps) {
  const [activeTab, setActiveTab] = useState<'TIMELINE' | 'RESUME' | 'AI_INSIGHTS'>('TIMELINE');

  const { job, currentStage, offer, interviews, aiInterviewSessions, statusHistories, resume } =
    application;

  const isTerminal =
    currentStage === 'HIRED' || currentStage === 'REJECTED' || currentStage === 'WITHDRAWN';

  const unread = application.hasUnreadUpdate;

  return (
    <div className="space-y-6">
      {/* 1. Header Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#1F2937] tracking-tight">
                {job.title}
              </h1>

              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                  currentStage === 'OFFERED' && offer?.status === 'ACCEPTED'
                    ? 'border-blue-300 bg-blue-50 text-blue-700'
                    : applicationStageStyles[currentStage]
                }`}
              >
                {currentStage === 'OFFERED' && offer?.status === 'ACCEPTED'
                  ? 'Đã nhận offer · Bước hợp đồng'
                  : applicationStageLabels[currentStage]}
              </span>

              {unread && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-extrabold text-rose-700">
                  <span className="size-1.5 rounded-full bg-rose-500 animate-pulse" />
                  Cập nhật mới
                </span>
              )}
            </div>

            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                <Building2 className="size-4 shrink-0 text-[#2563EB]" />
                {job.company?.name ?? 'Nhà tuyển dụng'}
              </span>
              {job.location && (
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <MapPin className="size-4 shrink-0 text-slate-400" />
                  {job.location}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <Calendar className="size-4 shrink-0 text-slate-400" />
                Ứng tuyển: {new Date(application.appliedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
              </span>
            </div>
          </div>

          {/* Header Action Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            {!isTerminal && (
              <CandidateWithdrawModal
                applicationId={application.id}
                jobTitle={job.title}
                token={token}
              />
            )}

            <Button
              asChild
              variant="outline"
              size="sm"
              className="border-slate-200 font-semibold text-[#1F2937] hover:border-[#2563EB] hover:bg-[#EFF6FF] hover:text-[#2563EB] transition-all"
            >
              <Link href={`/candidate/jobs/${job.id}`} target="_blank">
                Xem tin tuyển dụng
                <ExternalLink className="ml-1.5 size-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* 2. Interactive 5-Stage Visual Stepper */}
      <ApplicationStepperProgress
        currentStage={currentStage}
        appliedAt={application.appliedAt}
        offerStatus={offer?.status}
      />

      {/* 3. Action Command Centers (Conditional) */}

      {/* 3A. Offer Command Center */}
      {offer && (
        <section className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1F2937]">
            <Award className="size-4 text-[#2563EB]" />
            <span>Thư mời nhận việc & Chế độ đãi ngộ</span>
          </div>
          <CandidateOfferCard
            applicationStage={currentStage}
            offer={offer}
            token={token}
            jobTitle={job.title}
            companyName={job.company?.name}
          />
        </section>
      )}

      {/* 3B. Interview Command Center */}
      {((interviews && interviews.length > 0) ||
        (aiInterviewSessions && aiInterviewSessions.length > 0)) && (
        <section className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1F2937]">
            <Clock className="size-4 text-[#2563EB]" />
            <span>Lịch trình phỏng vấn & Đánh giá năng lực</span>
          </div>
          <CandidateApplicationInterviews
            interviews={interviews || []}
            aiSessions={aiInterviewSessions || []}
            token={token}
            now={now}
            recruiterInfo={job.recruiter}
            closed={isTerminal || currentStage === 'OFFERED'}
          />
        </section>
      )}

      {/* 3C. Hired Success Card & Contract Fast-Action */}
      {currentStage === 'HIRED' && (
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/70 via-white to-white p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-700">
                <ShieldCheck className="size-6" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-emerald-950">
                  Chúc mừng bạn đã gia nhập {job.company?.name ?? 'công ty'}!
                </h3>
                <p className="mt-0.5 text-xs text-emerald-800 leading-relaxed">
                  Quy trình tuyển dụng đã hoàn tất. Bạn có thể kiểm tra toàn văn hợp đồng lao động đã ký
                  và chứng nhận kiểm toán điện tử bất kỳ lúc nào tại Cổng Hợp đồng.
                </p>
              </div>
            </div>
            <Button
              asChild
              className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-xs shrink-0"
            >
              <Link href="/candidate/contracts">
                <FileCheck className="size-4 mr-1.5" />
                Đến Cổng Hợp đồng
              </Link>
            </Button>
          </div>
        </div>
      )}

      {/* 4. Tabbed Contextual Panes */}
      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-xs overflow-hidden">
        {/* Tab Headers */}
        <div className="flex border-b border-slate-200 bg-slate-50/60 px-4">
          <button
            type="button"
            onClick={() => setActiveTab('TIMELINE')}
            className={`flex items-center gap-2 py-3 px-3 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'TIMELINE'
                ? 'border-[#2563EB] text-[#2563EB]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <History className="size-3.5" />
            Tiến trình & Lịch sử ({statusHistories?.length ?? 0})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('RESUME')}
            className={`flex items-center gap-2 py-3 px-3 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'RESUME'
                ? 'border-[#2563EB] text-[#2563EB]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <FileText className="size-3.5" />
            Hồ sơ đã nộp
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('AI_INSIGHTS')}
            className={`flex items-center gap-2 py-3 px-3 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'AI_INSIGHTS'
                ? 'border-[#2563EB] text-[#2563EB]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Sparkles className="size-3.5 text-amber-500" />
            Gợi ý chuẩn bị & AI
          </button>
        </div>

        {/* Tab Content Panes */}
        <div className="p-5">
          {/* Tab 1: Timeline */}
          {activeTab === 'TIMELINE' && (
            <div className="space-y-4">
              {!statusHistories || statusHistories.length === 0 ? (
                <p className="text-xs text-slate-500 italic">Chưa có lịch sử cập nhật trạng thái.</p>
              ) : (
                <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                  {statusHistories.map((hist, idx) => {
                    const targetStage = hist.newStage ?? hist.toStage ?? '';
                    const prevStage = hist.previousStage ?? hist.fromStage;
                    return (
                    <div key={hist.id || idx} className="relative group">
                      {/* Timeline Dot */}
                      <span className="absolute -left-6 top-1 flex size-3.5 items-center justify-center rounded-full bg-white ring-4 ring-white">
                        <span className="size-2 rounded-full bg-[#2563EB]" />
                      </span>

                      <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs transition-colors hover:bg-slate-50">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[#1F2937]">
                            {prevStage && prevStage === targetStage ? 'Cập nhật tại trạng thái:' : 'Chuyển sang:'}{' '}
                            <span className="text-[#2563EB]">
                              {applicationStageLabels[targetStage as keyof typeof applicationStageLabels] ?? targetStage}
                            </span>
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {new Date(hist.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                          </span>
                        </div>
                        {prevStage && prevStage !== targetStage && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            Trạng thái trước: {applicationStageLabels[prevStage as keyof typeof applicationStageLabels] ?? prevStage}
                          </p>
                        )}
                        {hist.note && (
                          <p className="mt-1 text-[11px] text-slate-600">
                            Ghi chú: {hist.note}
                          </p>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Resume */}
          {activeTab === 'RESUME' && (
            <div className="space-y-4">
              {resume ? (
                <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200/90 bg-[#EFF6FF]/40">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-lg bg-white border border-blue-200 text-[#2563EB] shadow-2xs">
                      <FileText className="size-6" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-[#1F2937]">
                        {resume.originalFileName}
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {resume.fileSizeBytes
                          ? `${(resume.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB`
                          : 'Tài liệu PDF'}
                        {' • '}
                        Đính kèm lúc {new Date(application.appliedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                      </p>
                    </div>
                  </div>

                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="border-blue-200 text-[#2563EB] hover:bg-blue-50 text-xs font-semibold"
                  >
                    <Link href="/candidate/profile">
                      <Eye className="size-3.5 mr-1" />
                      Xem trong hồ sơ
                    </Link>
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-slate-500 italic">
                  Đơn ứng tuyển sử dụng thông tin hồ sơ trực tuyến SmartRecruit.
                </p>
              )}
            </div>
          )}

          {/* Tab 3: AI Insights */}
          {activeTab === 'AI_INSIGHTS' && (
            <div className="space-y-4">
              <CandidatePremiumActions
                key={application.id}
                jobId={job.id}
                applicationId={application.id}
                hasApplied
              />
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
