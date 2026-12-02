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
  const accepted = item.candidateResponse === 'ACCEPTED';
  const pastEnd = item.status !== 'IN_PROGRESS' && now >= end;
  // A score needs the candidate's acceptance (the API enforces the same rule).
  const needsResult = !closed && !noShow && !reschedule &&
    (awaitingReview || (accepted && pastEnd));
  // The time has passed but the candidate never accepted: HR can only mark a
  // no-show, reschedule or cancel.
  const unconfirmed = !closed && !noShow && !reschedule && !awaitingReview &&
    !accepted && pastEnd;
  const active = !closed && !noShow && !reschedule && !needsResult && !unconfirmed;
  const meetingUrl = /^https?:\/\//i.test(item.locationOrLink?.trim() ?? '')
    ? item.locationOrLink?.trim()
    : undefined;

  return {
    noShow,
    awaitingReview,
    closed,
    reschedule,
    accepted,
    needsResult,
    unconfirmed,
    active,
    meetingUrl,
    needsMeetingLink: active && item.type === 'ONLINE' && !meetingUrl,
    canJoin: active && Boolean(meetingUrl) &&
      (now >= start || item.status === 'IN_PROGRESS'),
  };
}
