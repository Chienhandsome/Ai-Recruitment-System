import { BadRequestException } from '@nestjs/common';
import {
  CandidateResponseStatus,
  InterviewRoundStatus,
  InterviewStatus,
} from '@prisma/client';
import { InterviewRoundDecision } from './dto/decide-interview-round.dto';

export interface InterviewForResult {
  status: InterviewStatus;
  candidateResponse: CandidateResponseStatus;
  scheduledAt: Date;
  round?: { status: InterviewRoundStatus } | null;
}

function formatVietnamTime(date: Date): string {
  return date.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/**
 * HR may record the result of a human interview only once it can have taken
 * place: the candidate accepted the invitation and the start time has passed.
 * Marking a no-show is the one result allowed without the candidate's
 * acceptance, because a candidate who never answered may simply not turn up.
 */
export function assertCanRecordInterviewResult(
  interview: InterviewForResult,
  decision: InterviewRoundDecision | undefined,
  now: Date,
): void {
  if (interview.status === InterviewStatus.CANCELLED) {
    throw new BadRequestException(
      'Buổi phỏng vấn này đã bị huỷ nên không thể ghi nhận kết quả.',
    );
  }

  // A completed interview can only be scored again while its round still
  // waits for HR's final decision ("Hoàn tất đánh giá").
  if (
    interview.status === InterviewStatus.COMPLETED &&
    interview.round?.status !== InterviewRoundStatus.AWAITING_REVIEW
  ) {
    throw new BadRequestException(
      'Buổi phỏng vấn này đã có kết quả. Không thể ghi nhận lại.',
    );
  }

  if (interview.status === InterviewStatus.RESCHEDULED) {
    throw new BadRequestException(
      'Buổi phỏng vấn đang chờ dời lịch. Vui lòng xếp lịch mới trước khi ghi nhận kết quả.',
    );
  }

  if (now < interview.scheduledAt) {
    throw new BadRequestException(
      `Chưa tới giờ phỏng vấn (${formatVietnamTime(interview.scheduledAt)}). Chỉ ghi nhận kết quả sau khi buổi phỏng vấn bắt đầu.`,
    );
  }

  if (
    interview.candidateResponse !== CandidateResponseStatus.ACCEPTED &&
    decision !== InterviewRoundDecision.NO_SHOW
  ) {
    throw new BadRequestException(
      'Ứng viên chưa xác nhận tham gia buổi phỏng vấn này nên chưa thể chấm điểm. Bạn có thể đánh dấu vắng mặt hoặc dời lịch.',
    );
  }
}
