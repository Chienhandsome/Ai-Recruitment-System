import type { AiInterviewSession, InterviewData } from './interview-api';

export function getCandidateAiInterviewStatus(session: AiInterviewSession, now: number) {
  const { status } = session;
  if (
    (status === 'CREATED' || status === 'IN_PROGRESS') &&
    Date.parse(session.expiresAt) <= now
  ) {
    return 'EXPIRED';
  }
  return status;
}

export function getCandidateInterviewState(interview: InterviewData, now: number) {
  const roundStatus = interview.round?.status;
  const response = interview.candidateResponse ?? 'PENDING';
  const start = Date.parse(interview.scheduledAt);
  const end = start + interview.durationMinutes * 60_000;
  const closed =
    interview.status === 'COMPLETED' ||
    interview.status === 'CANCELLED' ||
    response === 'DECLINED' ||
    roundStatus === 'AWAITING_REVIEW' ||
    roundStatus === 'PASSED' ||
    roundStatus === 'FAILED' ||
    roundStatus === 'CANCELLED' ||
    roundStatus === 'EXPIRED';
  const noShow = roundStatus === 'NO_SHOW';
  const awaitingReschedule = response === 'RESCHEDULE_REQUESTED';
  const inProgress = interview.status === 'IN_PROGRESS';
  const past = !inProgress && now >= end;

  return {
    past,
    inHistory: closed || (past && !noShow && !awaitingReschedule),
    canRespond: !closed && (noShow || (!inProgress && !past)),
    canAddToCalendar: !closed && !inProgress && !noShow && !awaitingReschedule && now < start,
    canJoin:
      !closed && !noShow && !awaitingReschedule && !past &&
      (response === 'ACCEPTED' || inProgress),
  };
}
