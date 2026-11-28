import { ApplicationStage } from '@prisma/client';

/**
 * Single source of truth for stage names shown to users in notifications.
 * Keep in sync with frontend/src/lib/application-stage.ts.
 */
export const APPLICATION_STAGE_LABELS: Record<ApplicationStage, string> = {
  RECEIVED: 'Đã tiếp nhận',
  SCREENING: 'Đang xem xét',
  SHORTLISTED: 'Đã qua vòng hồ sơ',
  INTERVIEW_SCHEDULED: 'Đã lên lịch phỏng vấn',
  INTERVIEWED: 'Đã phỏng vấn',
  OFFERED: 'Đã gửi đề nghị',
  HIRED: 'Đã tuyển dụng',
  REJECTED: 'Chưa phù hợp',
  WITHDRAWN: 'Đã rút hồ sơ',
};
