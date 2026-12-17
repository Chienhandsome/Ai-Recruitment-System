import { applyLiveProcessSchedule, applyLiveRoundSchedule } from './round-schedule.util';

describe('round-schedule.util', () => {
  const old = new Date('2026-12-14T02:00:00Z');
  const moved = new Date('2026-12-18T02:00:00Z');

  it('lấy giờ buổi hẹn mới nhất chưa hủy thay cho giờ cũ của vòng', () => {
    const r = applyLiveRoundSchedule({
      scheduledAt: old,
      interviews: [
        { status: 'CANCELLED', scheduledAt: new Date('2026-12-20T02:00:00Z') },
        { status: 'SCHEDULED', scheduledAt: moved },
      ],
    });
    expect(r.scheduledAt).toBe(moved);
  });

  it('không có buổi hẹn hiệu lực thì giữ giờ vòng', () => {
    const r = applyLiveRoundSchedule({ scheduledAt: old, interviews: [] });
    expect(r.scheduledAt).toBe(old);
  });

  it('áp dụng cho toàn bộ vòng của quy trình', () => {
    const p = applyLiveProcessSchedule({
      rounds: [{ scheduledAt: old, interviews: [{ status: 'SCHEDULED', scheduledAt: moved }] }],
    });
    expect(p.rounds![0].scheduledAt).toBe(moved);
  });
});
