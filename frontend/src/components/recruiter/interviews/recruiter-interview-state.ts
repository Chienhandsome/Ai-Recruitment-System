import type { InterviewData } from '@/lib/interview-api';

export function recruiterInterviewState(item: InterviewData, now: number) {
  const start = Date.parse(item.scheduledAt);
  const end = start + item.durationMinutes * 60_000;
  const noShow = item.round?.status === 'NO_SHOW';
  const awaitingReview = item.round?.status === 'AWAITING_REVIEW';
  const closed = (item.status === 'COMPLETED' && !awaitingReview) || item.status === 'CANCELLED' ||
    item.candidateResponse === 'DECLINED' ||
    item.round?.status === 'PASSED' || item.round?.status === 'FAILED' ||
    item.round?.status === 'CANCELLED' || item.round?.status === 'EXPIRED';
  const reschedule = !closed && item.candidateResponse === 'RESCHEDULE_REQUESTED';
  const needsResult = !closed && !noShow && !reschedule &&
    (awaitingReview || (item.status !== 'IN_PROGRESS' && now >= end));
  const active = !closed && !noShow && !reschedule && !needsResult;
  const meetingUrl = /^https?:\/\//i.test(item.locationOrLink?.trim() ?? '')
    ? item.locationOrLink?.trim()
    : undefined;

  return {
    noShow,
    awaitingReview,
    closed,
    reschedule,
    needsResult,
    active,
    meetingUrl,
    needsMeetingLink: active && item.type === 'ONLINE' && !meetingUrl,
    canJoin: active && Boolean(meetingUrl) &&
      (now >= start || item.status === 'IN_PROGRESS'),
  };
}
