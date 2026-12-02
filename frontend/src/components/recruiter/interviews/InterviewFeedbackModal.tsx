'use client';

import React, { useState } from 'react';
import {
  X,
  Award,
  FileText,
  Loader2,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Sparkles,
  Clock,
  UserX,
} from 'lucide-react';
import { toast } from 'sonner';
import { type InterviewData, submitInterviewFeedback } from '@/lib/interview-api';

interface InterviewFeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  interview: InterviewData;
  candidateName: string;
  onSuccess: () => void | Promise<void>;
}

export function InterviewFeedbackModal({
  isOpen,
  onClose,
  token,
  interview,
  candidateName,
  onSuccess,
}: InterviewFeedbackModalProps) {
  // Scoring needs the candidate's acceptance (the API refuses otherwise). A
  // candidate who never accepted can only be marked as a no-show.
  const canScore =
    interview.candidateResponse === 'ACCEPTED' ||
    interview.round?.status === 'AWAITING_REVIEW';
  const [score, setScore] = useState<number>(
    !canScore
      ? 0
      : interview.score !== undefined && interview.score !== null ? Number(interview.score) : 80,
  );
  const [decision, setDecision] = useState<'PASSED' | 'FAILED' | 'NO_SHOW' | 'PENDING'>(
    !canScore
      ? 'NO_SHOW'
      : (interview.score !== undefined && interview.score !== null)
        ? (Number(interview.score) >= 70 ? 'PASSED' : 'FAILED')
        : 'PASSED',
  );
  // Ghi chú lúc lên lịch không phải nhận xét: chỉ nạp lại khi buổi này đã được chấm.
  const [interviewerNotes, setInterviewerNotes] = useState(
    interview.score !== undefined && interview.score !== null ? interview.interviewerNotes || '' : '',
  );
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!interviewerNotes.trim()) {
      toast.error('Vui lòng nhập nhận xét đánh giá buổi phỏng vấn');
      return;
    }

    setSubmitting(true);
    try {
      await submitInterviewFeedback(token, interview.id, {
        score,
        interviewerNotes: interviewerNotes.trim(),
        decision: decision === 'PENDING' ? undefined : decision,
      });

      if (decision === 'PASSED') {
        toast.success('Đã lưu kết quả: Ứng viên ĐẠT vòng phỏng vấn!');
      } else if (decision === 'FAILED') {
        toast.info('Đã lưu kết quả: Ứng viên KHÔNG ĐẠT và đã dừng quy trình.');
      } else if (decision === 'NO_SHOW') {
        toast.warning('Đã đánh dấu No-Show: Ứng viên có 24 giờ để gửi đề xuất dời lịch lại.');
      } else {
        toast.success('Đã lưu điểm và nhận xét (Vòng đang chờ HR duyệt).');
      }

      await onSuccess();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể lưu kết quả phỏng vấn');
    } finally {
      setSubmitting(false);
    }
  };

  const scoreCategories = [
    { label: 'Xuất sắc', min: 90, color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    { label: 'Đạt yêu cầu', min: 70, color: 'bg-blue-50 text-[#2563EB] border-blue-200' },
    { label: 'Cân nhắc', min: 50, color: 'bg-amber-50 text-amber-700 border-amber-200' },
    { label: 'Không đạt', min: 0, color: 'bg-rose-50 text-rose-700 border-rose-200' },
  ];

  const currentCategory =
    score >= 90
      ? scoreCategories[0]
      : score >= 70
        ? scoreCategories[1]
        : score >= 50
          ? scoreCategories[2]
          : scoreCategories[3];

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden font-sans">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-[#EFF6FF] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-[#2563EB] text-white shadow-sm">
              <Award className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#1F2937]">
                Đánh Giá &amp; Chấm Điểm Phỏng Vấn
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ứng viên: <strong className="text-[#2563EB]">{candidateName}</strong> •{' '}
                {interview.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg p-2 text-slate-400 hover:bg-white hover:text-slate-600 transition-colors"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {!canScore && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="size-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                <span className="font-bold block">Ứng viên chưa xác nhận tham gia buổi phỏng vấn này</span>
                Chưa thể chấm điểm. Bạn chỉ có thể đánh dấu vắng mặt, hoặc đóng hộp thoại này để dời / huỷ lịch.
              </span>
            </div>
          )}

          {/* Điểm số */}
          {canScore && (
          <div className="rounded-2xl border border-blue-100 bg-[#EFF6FF]/50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[#1F2937] uppercase tracking-wider">
                Điểm số đánh giá (Thang 100)
              </label>
              <div className="flex items-center gap-2">
                <span
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${currentCategory.color}`}
                >
                  {currentCategory.label}
                </span>
                <span className="text-2xl font-black text-[#2563EB] font-mono">
                  {score}
                  <span className="text-sm font-semibold text-slate-400">/100</span>
                </span>
              </div>
            </div>

            <input
              type="range"
              min="0"
              max="100"
              value={score}
              onChange={(e) => setScore(Number(e.target.value))}
              className="w-full h-2 bg-blue-200 rounded-lg appearance-none cursor-pointer accent-[#2563EB]"
            />

            <div className="flex justify-between text-[11px] font-bold text-slate-400 px-1">
              <span>0 (Kém)</span>
              <span>50 (Trung bình)</span>
              <span>70 (Đạt)</span>
              <span>90+ (Xuất sắc)</span>
            </div>
          </div>
          )}

          {/* Nhận xét đánh giá */}
          <div>
            <label className="block text-xs font-bold text-[#1F2937] uppercase tracking-wider mb-1.5 flex items-center justify-between">
              <span>
                Nhận xét chi tiết sau phỏng vấn <span className="text-rose-500">*</span>
              </span>
              <FileText className="size-3.5 text-slate-400" />
            </label>
            <textarea
              value={interviewerNotes}
              onChange={(e) => setInterviewerNotes(e.target.value)}
              rows={4}
              placeholder="VD: Ứng viên nắm chắc kiến thức React, Next.js và State Management. Trả lời tình huống hệ thống tốt. Thái độ cầu tiến, phù hợp văn hóa team..."
              className="w-full rounded-xl border border-slate-200 p-3 text-xs font-medium text-[#1F2937] outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100 resize-none transition-all"
              required
            />
          </div>

          {/* Quyết định kết quả phỏng vấn */}
          <div>
            <label className="block text-xs font-bold text-[#1F2937] uppercase tracking-wider mb-2">
              Quyết định kết quả vòng phỏng vấn
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => setDecision('PASSED')}
                disabled={!canScore}
                className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between disabled:cursor-not-allowed disabled:opacity-40 ${
                  decision === 'PASSED'
                    ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500 shadow-sm'
                    : 'border-slate-200 bg-white hover:border-emerald-300'
                }`}
              >
                <div className="flex items-center gap-1.5 text-emerald-700 font-bold text-xs">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                  Đạt vòng này (PASSED)
                </div>
                <span className="text-[10px] text-slate-500 mt-1.5 leading-relaxed">
                  Ứng viên đạt yêu cầu. Tự động chuyển tiếp vòng sau hoặc hoàn tất quy trình nếu là vòng cuối.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDecision('FAILED')}
                disabled={!canScore}
                className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between disabled:cursor-not-allowed disabled:opacity-40 ${
                  decision === 'FAILED'
                    ? 'border-rose-500 bg-rose-50 ring-2 ring-rose-500 shadow-sm'
                    : 'border-slate-200 bg-white hover:border-rose-300'
                }`}
              >
                <div className="flex items-center gap-1.5 text-rose-700 font-bold text-xs">
                  <XCircle className="size-4 shrink-0 text-rose-600" />
                  Chưa đạt (FAILED)
                </div>
                <span className="text-[10px] text-slate-500 mt-1.5 leading-relaxed">
                  Ứng viên không đạt yêu cầu. Dừng quy trình và chuyển hồ sơ sang Chưa phù hợp (Từ chối).
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDecision('NO_SHOW');
                  setScore(0);
                }}
                className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between ${
                  decision === 'NO_SHOW'
                    ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-500 shadow-sm'
                    : 'border-slate-200 bg-white hover:border-amber-300'
                }`}
              >
                <div className="flex items-center gap-1.5 text-amber-700 font-bold text-xs">
                  <UserX className="size-4 shrink-0 text-amber-600" />
                  Vắng mặt (No-Show)
                </div>
                <span className="text-[10px] text-slate-500 mt-1.5 leading-relaxed">
                  Ứng viên không tham gia. Hệ thống sẽ mở 24 giờ cho ứng viên đề xuất dời lịch lại.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setDecision('PENDING')}
                disabled={!canScore}
                className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between disabled:cursor-not-allowed disabled:opacity-40 ${
                  decision === 'PENDING'
                    ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-500 shadow-sm'
                    : 'border-slate-200 bg-white hover:border-blue-300'
                }`}
              >
                <div className="flex items-center gap-1.5 text-[#2563EB] font-bold text-xs">
                  <Clock className="size-4 shrink-0 text-[#2563EB]" />
                  Lưu tạm (Chờ duyệt)
                </div>
                <span className="text-[10px] text-slate-500 mt-1.5 leading-relaxed">
                  Chỉ lưu điểm và nhận xét để hội đồng HR/Lead xem xét trước khi ra quyết định.
                </span>
              </button>
            </div>

            {decision === 'NO_SHOW' && (
              <div className="rounded-xl bg-amber-50 p-3 border border-amber-200 text-xs text-amber-900 flex items-start gap-2 mt-3">
                <AlertCircle className="size-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block">Chính sách xử lý Vắng mặt (No-Show)</span>
                  <span className="text-amber-800 text-[11px] block mt-0.5">
                    Hệ thống sẽ gửi thông báo cấp thời hạn 24 giờ cho ứng viên đề xuất khung giờ mới. Nếu sau 24 giờ ứng viên không phản hồi, hồ sơ sẽ tự động chuyển sang trạng thái Chưa phù hợp (Từ chối).
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Footer Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors disabled:opacity-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold shadow-md shadow-blue-600/20 active:scale-95 transition-all disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Đang lưu...
                </>
              ) : (
                <>
                  <Award className="size-4" />
                  Lưu Đánh Giá
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
