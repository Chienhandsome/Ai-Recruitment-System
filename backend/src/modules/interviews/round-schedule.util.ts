/**
 * Giờ hiển thị của một vòng phỏng vấn phải khớp buổi hẹn đang hiệu lực.
 * `InterviewRound.scheduledAt` là bản chụp lúc lên lịch; các bản dời lịch cũ
 * (trước khi update() đồng bộ sang vòng) để lại giá trị lệch. Khi đọc, lấy
 * buổi hẹn mới nhất chưa bị hủy làm nguồn sự thật, nên dữ liệu cũ tự đúng
 * mà không cần sửa DB.
 */
type LiveInterview = {
  status?: string | null;
  scheduledAt?: Date | string | null;
  durationMinutes?: number | null;
  locationOrLink?: string | null;
};

type RoundLike = {
  scheduledAt?: Date | string | null;
  durationMinutes?: number | null;
  locationOrLink?: string | null;
  interviews?: LiveInterview[] | null;
};

export function applyLiveRoundSchedule<R extends RoundLike>(round: R): R {
  const live = (round.interviews ?? []).find(
    (it) => it.status !== 'CANCELLED' && it.scheduledAt,
  );
  if (!live) return round;
  const next: R = { ...round, scheduledAt: live.scheduledAt };
  if ('durationMinutes' in round && live.durationMinutes != null) {
    next.durationMinutes = live.durationMinutes;
  }
  if ('locationOrLink' in round && live.locationOrLink != null) {
    next.locationOrLink = live.locationOrLink;
  }
  return next;
}

export function applyLiveProcessSchedule<P extends { rounds?: RoundLike[] | null }>(
  process: P,
): P {
  if (!process?.rounds) return process;
  return { ...process, rounds: process.rounds.map(applyLiveRoundSchedule) };
}
