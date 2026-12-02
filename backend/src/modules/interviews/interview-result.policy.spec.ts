import { BadRequestException } from '@nestjs/common';
import {
  CandidateResponseStatus,
  InterviewRoundStatus,
  InterviewStatus,
} from '@prisma/client';
import { InterviewRoundDecision } from './dto/decide-interview-round.dto';
import {
  assertCanRecordInterviewResult,
  type InterviewForResult,
} from './interview-result.policy';

const scheduledAt = new Date('2026-12-05T02:00:00.000Z'); // 09:00 in Vietnam
const before = new Date('2026-12-05T01:59:00.000Z');
const after = new Date('2026-12-05T03:00:00.000Z');

function interview(overrides: Partial<InterviewForResult> = {}): InterviewForResult {
  return {
    status: InterviewStatus.SCHEDULED,
    candidateResponse: CandidateResponseStatus.ACCEPTED,
    scheduledAt,
    round: { status: InterviewRoundStatus.SCHEDULED },
    ...overrides,
  };
}

const scoringDecisions = [
  InterviewRoundDecision.PASSED,
  InterviewRoundDecision.FAILED,
  undefined, // score now, decide later (AWAITING_REVIEW)
];

describe('assertCanRecordInterviewResult', () => {
  it('lets HR score an accepted interview once it has started', () => {
    for (const decision of scoringDecisions) {
      expect(() =>
        assertCanRecordInterviewResult(interview(), decision, after),
      ).not.toThrow();
    }
  });

  it('refuses a score while the candidate has not accepted the invitation', () => {
    for (const decision of scoringDecisions) {
      expect(() =>
        assertCanRecordInterviewResult(
          interview({ candidateResponse: CandidateResponseStatus.PENDING }),
          decision,
          after,
        ),
      ).toThrow('Ứng viên chưa xác nhận tham gia');
    }
  });

  it('still allows marking a no-show when the candidate never answered', () => {
    expect(() =>
      assertCanRecordInterviewResult(
        interview({ candidateResponse: CandidateResponseStatus.PENDING }),
        InterviewRoundDecision.NO_SHOW,
        after,
      ),
    ).not.toThrow();
  });

  it('refuses any result before the interview starts, even when accepted', () => {
    for (const decision of [...scoringDecisions, InterviewRoundDecision.NO_SHOW]) {
      expect(() =>
        assertCanRecordInterviewResult(interview(), decision, before),
      ).toThrow('Chưa tới giờ phỏng vấn');
    }
  });

  it('refuses cancelled interviews and interviews waiting to be rescheduled', () => {
    expect(() =>
      assertCanRecordInterviewResult(
        interview({ status: InterviewStatus.CANCELLED }),
        InterviewRoundDecision.PASSED,
        after,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      assertCanRecordInterviewResult(
        interview({
          status: InterviewStatus.RESCHEDULED,
          candidateResponse: CandidateResponseStatus.RESCHEDULE_REQUESTED,
        }),
        InterviewRoundDecision.PASSED,
        after,
      ),
    ).toThrow('đang chờ dời lịch');
  });

  it('allows finishing the review of a round that waits for HR, but not re-scoring a decided one', () => {
    expect(() =>
      assertCanRecordInterviewResult(
        interview({
          status: InterviewStatus.COMPLETED,
          round: { status: InterviewRoundStatus.AWAITING_REVIEW },
        }),
        InterviewRoundDecision.PASSED,
        after,
      ),
    ).not.toThrow();
    expect(() =>
      assertCanRecordInterviewResult(
        interview({
          status: InterviewStatus.COMPLETED,
          round: { status: InterviewRoundStatus.PASSED },
        }),
        InterviewRoundDecision.FAILED,
        after,
      ),
    ).toThrow('đã có kết quả');
  });
});
