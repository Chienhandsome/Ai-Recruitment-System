'use client';

import React from 'react';
import {
  Check,
  Clock,
  Briefcase,
  UserCheck,
  CalendarCheck,
  Award,
  FileSignature,
  AlertCircle,
  XCircle,
} from 'lucide-react';
import type { CandidateApplicationStage } from '@/lib/candidate-api';

interface ApplicationStepperProgressProps {
  currentStage: CandidateApplicationStage;
  appliedAt?: string;
  offerStatus?: string;
}

interface StepDef {
  key: string;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.ElementType;
}

const STEPS: StepDef[] = [
  {
    key: 'RECEIVED',
    label: 'Tiếp nhận hồ sơ',
    shortLabel: 'Tiếp nhận',
    description: 'Hồ sơ đã được gửi tới nhà tuyển dụng',
    icon: Briefcase,
  },
  {
    key: 'SCREENING',
    label: 'Sàng lọc & Đánh giá',
    shortLabel: 'Sàng lọc',
    description: 'Nhà tuyển dụng & AI đánh giá hồ sơ',
    icon: UserCheck,
  },
  {
    key: 'INTERVIEW',
    label: 'Phỏng vấn',
    shortLabel: 'Phỏng vấn',
    description: 'Trao đổi chuyên môn và văn hóa làm việc',
    icon: CalendarCheck,
  },
  {
    key: 'OFFERED',
    label: 'Đề nghị nhận việc',
    shortLabel: 'Đề nghị',
    description: 'Xem xét chế độ đãi ngộ & phúc lợi',
    icon: Award,
  },
  {
    key: 'HIRED',
    label: 'Ký kết & Tuyển dụng',
    shortLabel: 'Ký kết',
    description: 'Hoàn tất ký hợp đồng và sẵn sàng onboard',
    icon: FileSignature,
  },
];

function getStageStepIndex(stage: CandidateApplicationStage): number {
  switch (stage) {
    case 'RECEIVED':
      return 0;
    case 'SCREENING':
    case 'SHORTLISTED':
      return 1;
    case 'INTERVIEW_SCHEDULED':
    case 'INTERVIEWED':
      return 2;
    case 'OFFERED':
      return 3;
    case 'HIRED':
      return 4;
    case 'REJECTED':
    case 'WITHDRAWN':
      return -1;
    default:
      return 0;
  }
}

export function ApplicationStepperProgress({
  currentStage,
  appliedAt,
  offerStatus,
}: ApplicationStepperProgressProps) {
  const isTerminalRejected = currentStage === 'REJECTED';
  const isTerminalWithdrawn = currentStage === 'WITHDRAWN';
  const currentStepIndex = getStageStepIndex(currentStage);

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition-all">
      {/* Terminal State Banners */}
      {isTerminalRejected && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 text-xs text-rose-800">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
          <div className="leading-relaxed">
            <p className="font-bold">Hồ sơ chưa phù hợp tại thời điểm này</p>
            <p className="mt-0.5 text-rose-700">
              Nhà tuyển dụng đã xem xét kỹ lưỡng nhưng chưa thể chọn hồ sơ của bạn cho vị trí này.
              Đừng nản lòng, hãy khám phá các cơ hội nghề nghiệp khác phù hợp với thế mạnh của bạn!
            </p>
          </div>
        </div>
      )}

      {isTerminalWithdrawn && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
          <XCircle className="mt-0.5 size-4 shrink-0 text-slate-500" />
          <div className="leading-relaxed">
            <p className="font-bold">Đã rút hồ sơ ứng tuyển</p>
            <p className="mt-0.5 text-slate-600">
              Bạn đã chủ động rút hồ sơ khỏi quy trình tuyển dụng này. Nhà tuyển dụng sẽ không tiếp tục xử lý hồ sơ.
            </p>
          </div>
        </div>
      )}

      {/* Stepper Progress Bar */}
      <div className="relative">
        {/* Connector Line behind circles */}
        <div className="absolute left-6 right-6 top-5 -translate-y-1/2 h-1 bg-slate-100 sm:left-10 sm:right-10">
          <div
            className="h-full bg-[#2563EB] transition-all duration-500 ease-out"
            style={{
              width:
                currentStepIndex >= 0
                  ? `${Math.min(100, (currentStepIndex / (STEPS.length - 1)) * 100)}%`
                  : '0%',
            }}
          />
        </div>

        {/* Step Nodes */}
        <div className="relative z-10 flex items-start justify-between">
          {STEPS.map((step, idx) => {
            const isCompleted = currentStepIndex > idx || currentStage === 'HIRED';
            const isCurrent = currentStepIndex === idx && currentStage !== 'HIRED';
            const isUpcoming = currentStepIndex < idx || currentStepIndex === -1;
            const StepIcon = step.icon;

            return (
              <div
                key={step.key}
                className="flex flex-col items-center text-center group cursor-default"
                style={{ width: `${100 / STEPS.length}%` }}
              >
                {/* Circle Icon Node */}
                <div
                  className={`flex size-9 sm:size-10 items-center justify-center rounded-full text-xs font-bold transition-all duration-300 ${
                    isCompleted
                      ? 'bg-[#2563EB] text-white shadow-xs ring-4 ring-blue-50'
                      : isCurrent
                        ? 'border-2 border-[#2563EB] bg-[#EFF6FF] text-[#2563EB] ring-4 ring-blue-100/70 shadow-sm animate-pulse'
                        : 'border border-slate-200 bg-white text-slate-400 group-hover:border-slate-300'
                  }`}
                >
                  {isCompleted ? (
                    <Check className="size-4 stroke-[2.5]" />
                  ) : isCurrent ? (
                    <StepIcon className="size-4 stroke-[2.2]" />
                  ) : (
                    <span>{idx + 1}</span>
                  )}
                </div>

                {/* Step Labels */}
                <div className="mt-2.5 px-0.5">
                  <p
                    className={`text-xs font-bold transition-colors line-clamp-1 ${
                      isCurrent
                        ? 'text-[#2563EB]'
                        : isCompleted
                          ? 'text-[#1F2937]'
                          : 'text-slate-400'
                    }`}
                  >
                    <span className="hidden sm:inline">{step.label}</span>
                    <span className="sm:hidden">{step.shortLabel}</span>
                  </p>
                  <p
                    className={`mt-0.5 hidden md:block text-[11px] leading-tight line-clamp-2 ${
                      isCurrent
                        ? 'text-slate-600 font-medium'
                        : isCompleted
                          ? 'text-slate-500'
                          : 'text-slate-400'
                    }`}
                  >
                    {step.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SLA & Stage Contextual Guidance Strip */}
      <div className="mt-5 rounded-xl border border-slate-100 bg-[#EFF6FF]/60 px-4 py-3 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-700 min-w-0">
          <Clock className="size-4 shrink-0 text-[#2563EB]" />
          <span className="truncate">
            {currentStage === 'RECEIVED' &&
              'Hồ sơ đã được tiếp nhận. Dự kiến phản hồi từ HR trong 2-3 ngày làm việc.'}
            {(currentStage === 'SCREENING' || currentStage === 'SHORTLISTED') &&
              'Đang thẩm định hồ sơ & đối chiếu tiêu chí công việc. Bạn sẽ nhận thông báo khi có kết quả.'}
            {(currentStage === 'INTERVIEW_SCHEDULED' || currentStage === 'INTERVIEWED') &&
              'Đang trong giai đoạn phỏng vấn. Vui lòng xác nhận tham gia đúng hạn hoặc đề xuất dời lịch nếu cần.'}
            {currentStage === 'OFFERED' &&
              (offerStatus === 'ACCEPTED'
                ? 'Đã đồng ý nhận việc! Vui lòng chờ nhà tuyển dụng chuyển hợp đồng điện tử để hoàn tất ký kết.'
                : 'Bạn có lời mời làm việc chính thức! Vui lòng kiểm tra mức đãi ngộ và phản hồi trước khi hết hạn.')}
            {currentStage === 'HIRED' &&
              'Tuyển dụng thành công! Chúc mừng bạn đã hoàn tất mọi thủ tục và chuẩn bị nhận việc.'}
            {currentStage === 'REJECTED' &&
              'Quy trình tuyển dụng kết thúc. Cảm ơn bạn đã quan tâm và ứng tuyển.'}
            {currentStage === 'WITHDRAWN' &&
              'Bạn đã rút đơn ứng tuyển thành công.'}
          </span>
        </div>

        {appliedAt && (
          <span className="shrink-0 font-medium text-slate-500 hidden sm:inline">
            Nộp ngày {new Date(appliedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
          </span>
        )}
      </div>
    </div>
  );
}
