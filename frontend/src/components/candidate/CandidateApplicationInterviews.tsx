'use client';

import { ChevronDown } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { CandidateInterviewCard } from './CandidateInterviewCard';
import { CandidateAiInterviewCard } from './CandidateAiInterviewCard';
import {
  getCandidateAiInterviewStatus,
  getCandidateInterviewState,
} from '@/lib/candidate-interview-state';
import { type InterviewData, type AiInterviewSession } from '@/lib/interview-api';

interface CandidateApplicationInterviewsProps {
  interviews?: InterviewData[];
  aiSessions?: AiInterviewSession[];
  token: string;
  now: number;
  recruiterInfo?: {
    title?: string | null;
    fullName?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null;
  /** The application moved past interviews (offer, hired, closed): unstarted AI rounds no longer apply. */
  closed?: boolean;
}

export function CandidateApplicationInterviews({
  interviews = [],
  aiSessions = [],
  token,
  now,
  recruiterInfo,
  closed = false,
}: CandidateApplicationInterviewsProps) {
  const router = useRouter();

  if (interviews.length === 0 && aiSessions.length === 0) {
    return null;
  }

  // Sort ascending by creation or scheduled time so Round 1 is first, Round 2 next
  const sortedInterviews = [...interviews].sort((a, b) => {
    const timeA = new Date(a.createdAt || a.scheduledAt).getTime();
    const timeB = new Date(b.createdAt || b.scheduledAt).getTime();
    return timeA - timeB;
  });

  const allPassed =
    sortedInterviews.length > 0 &&
    sortedInterviews.every((i) => i.round?.status === 'PASSED') &&
    (aiSessions.length === 0 || aiSessions.every((s) => s.status === 'COMPLETED'));

  const contactHref = recruiterInfo?.email
    ? `mailto:${recruiterInfo.email}`
    : recruiterInfo?.phone
      ? `tel:${recruiterInfo.phone}`
      : undefined;

  const skippedAi = closed
    ? aiSessions.filter((session) => getCandidateAiInterviewStatus(session, now) === 'CREATED')
    : [];
  const visibleAiSessions = closed
    ? aiSessions.filter((session) => !skippedAi.includes(session))
    : aiSessions;

  const rounds = [
    ...visibleAiSessions.map((session, index) => {
      const status = getCandidateAiInterviewStatus(session, now);
      const order = session.round?.order || index + 1;
      return {
        order,
        dueAt: Date.parse(session.expiresAt),
        inHistory: status !== 'CREATED' && status !== 'IN_PROGRESS',
        expired: status === 'EXPIRED',
        card: (
          <CandidateAiInterviewCard
            key={session.id}
            session={session}
            status={status}
            roundIndex={order}
            contactHref={contactHref}
          />
        ),
      };
    }),
    ...sortedInterviews.map((interview, index) => {
      const state = getCandidateInterviewState(interview, now);
      const order = interview.round?.order || aiSessions.length + index + 1;
      return {
        order,
        dueAt: Date.parse(interview.scheduledAt),
        inHistory: state.inHistory,
        expired: interview.round?.status === 'EXPIRED',
        card: (
          <CandidateInterviewCard
            key={interview.id}
            interview={interview}
            state={state}
            token={token}
            recruiterInfo={recruiterInfo}
            roundIndex={order}
            onRefresh={() => router.refresh()}
          />
        ),
      };
    }),
  ];
  const active = rounds.filter((round) => !round.inHistory).sort((a, b) => a.dueAt - b.dueAt);
  const history = rounds.filter((round) => round.inHistory).sort((a, b) => a.order - b.order);
  const expiredCount = history.filter((round) => round.expired).length;

  return (
    <div className="space-y-3">
      {allPassed && (
        <div className="flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 shadow-2xs">
          <span className="text-base">🎉</span>
          <span>Chúc mừng! Bạn đã hoàn thành xuất sắc các vòng phỏng vấn và đang chờ phản hồi từ nhà tuyển dụng.</span>
        </div>
      )}

      {skippedAi.length > 0 && (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          {skippedAi.length} vòng phỏng vấn AI chưa làm không còn cần thiết vì hồ sơ đã sang bước tiếp theo.
        </p>
      )}

      {active.length > 0 ? (
        <section className="space-y-2.5">
          <h3 className="text-sm font-bold text-slate-900">Các vòng phỏng vấn đang mở</h3>
          {active.map((round) => round.card)}
        </section>
      ) : !allPassed && !closed && (
        <p className="text-sm text-slate-600">Hiện không có vòng phỏng vấn đang mở.</p>
      )}

      {history.length > 0 && (
        <details className="group/history rounded-xl border border-slate-200 bg-slate-50">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 [&::-webkit-details-marker]:hidden">
            <span>
              Lịch sử phỏng vấn <span className="font-normal text-slate-600">
                ({history.length}){expiredCount > 0 && ` · ${expiredCount} hết hạn`}
              </span>
            </span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open/history:rotate-180" />
          </summary>
          <div className="space-y-2.5 px-3 pb-3">
            {history.map((round) => round.card)}
          </div>
        </details>
      )}
    </div>
  );
}
