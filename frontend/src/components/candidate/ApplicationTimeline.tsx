'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, FileText, History } from 'lucide-react';
import { applicationStageLabels } from '@/lib/application-stage';
import type { CandidateApplicationStage } from '@/lib/candidate-api';

interface ApplicationTimelineProps {
  appliedAt: string;
  currentStage: CandidateApplicationStage;
  statusHistories?: Array<{
    id: string;
    fromStage: string | null;
    toStage: string;
    createdAt: string;
  }>;
  resume?: {
    id: string;
    originalFileName: string;
    mimeType?: string;
    fileSizeBytes?: number;
    createdAt?: string;
  } | null;
}

export function ApplicationTimeline({
  appliedAt,
  currentStage,
  statusHistories = [],
  resume,
}: ApplicationTimelineProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {resume ? (
            <div className="flex items-center gap-1.5 font-medium text-slate-700">
              <FileText className="size-3.5 text-[#2563EB]" />
              <span>CV nộp: <strong className="font-semibold text-slate-900">{resume.originalFileName}</strong></span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 font-medium text-slate-500">
              <FileText className="size-3.5" />
              <span>Hồ sơ trực tuyến</span>
            </div>
          )}
        </div>

        {statusHistories.length > 0 && (
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="flex items-center gap-1 font-semibold text-[#2563EB] hover:underline"
          >
            <History className="size-3" />
            <span>Lịch sử trạng thái ({statusHistories.length})</span>
            {isExpanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
          </button>
        )}
      </div>

      {isExpanded && statusHistories.length > 0 && (
        <div className="mt-3 space-y-2 border-t border-slate-200 pt-2.5">
          {statusHistories.map((h, idx) => {
            const stageLabel = applicationStageLabels[h.toStage as CandidateApplicationStage] || h.toStage;
            const fromLabel = h.fromStage
              ? applicationStageLabels[h.fromStage as CandidateApplicationStage] || h.fromStage
              : null;
            return (
              <div key={h.id || idx} className="flex items-start gap-2.5 text-[11px] text-slate-600">
                <span className="mt-1 size-1.5 shrink-0 rounded-full bg-[#2563EB]" />
                <div className="flex-1">
                  <span className="font-semibold text-slate-900">{stageLabel}</span>
                  {fromLabel && <span className="text-slate-500"> (từ {fromLabel})</span>}
                  <span className="ml-2 text-slate-400">
                    {new Date(h.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                  </span>
                </div>
              </div>
            );
          })}
          <div className="flex items-start gap-2.5 text-[11px] text-slate-500">
            <span className="mt-1 size-1.5 shrink-0 rounded-full bg-slate-300" />
            <div>
              <span>Gửi hồ sơ ứng tuyển</span>
              <span className="ml-2 text-slate-400">
                {new Date(appliedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
