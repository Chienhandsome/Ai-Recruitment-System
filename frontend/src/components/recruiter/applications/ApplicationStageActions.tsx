'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Loader2, MoreHorizontal, Trash2, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  type ApplicationStage,
  deleteRecruiterApplication,
  RecruiterApiError,
  updateApplicationStage,
} from '@/lib/recruiter-api';
import {
  applicationStageLabels,
  getStageActionKind,
  getStageActionLabel,
  getStageActionTitle,
} from '@/lib/application-stage';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

interface ApplicationStageActionsProps {
  token: string;
  applicationId: string;
  candidateName?: string | null;
  currentStage: ApplicationStage;
  allowedTransitions: ApplicationStage[];
  currentHrNotes?: string | null;
  onUpdated: () => void | Promise<void>;
  onScheduleInterview?: () => void;
  onOpenOfferModal?: () => void;
  managedInterviewProcess?: boolean;
  canMakeOffer?: boolean;
}

function noteRequired(current: ApplicationStage, target: ApplicationStage) {
  return (
    target === 'REJECTED' ||
    current === 'REJECTED' ||
    (current === 'OFFERED' && target === 'SHORTLISTED') ||
    (target === 'SCREENING' && (current === 'SHORTLISTED' || current === 'OFFERED'))
  );
}

export function ApplicationStageActions({
  token,
  applicationId,
  candidateName,
  currentStage,
  allowedTransitions,
  currentHrNotes,
  onUpdated,
  onScheduleInterview,
  onOpenOfferModal,
  managedInterviewProcess = false,
  canMakeOffer,
}: ApplicationStageActionsProps) {
  const [target, setTarget] = useState<ApplicationStage | null>(null);
  const [note, setNote] = useState('');
  const [hrNotes, setHrNotes] = useState(currentHrNotes ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const deleteTitleId = useId();
  const deleteDescriptionId = useId();

  useEffect(() => {
    const dialog = deleteDialog.current;
    if (!deleteOpen || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [deleteOpen]);

  const actionableTransitions = (
    managedInterviewProcess
      ? allowedTransitions.filter((stage) => stage !== 'INTERVIEW_SCHEDULED')
      : allowedTransitions
  )
    .filter((stage) => stage !== 'HIRED')
    .filter((stage) => {
      if (stage === 'OFFERED') {
        // Chỉ xuất hiện sau khi đã hoàn tất tất cả quy trình phỏng vấn
        return canMakeOffer ?? (currentStage === 'INTERVIEWED');
      }
      return true;
    });

  // Forward steps and "reject" stay visible. Sending an application back is
  // rarely wanted, so it lives in the "⋯" menu instead of competing for attention.
  const backTransitions = actionableTransitions.filter(
    (stage) => getStageActionKind(currentStage, stage) === 'back',
  );
  const visibleTransitions = actionableTransitions
    .filter((stage) => getStageActionKind(currentStage, stage) !== 'back')
    // Order: next step first, reopen next, reject always last.
    .sort((a, b) => {
      const rank = (stage: ApplicationStage) => {
        const kind = getStageActionKind(currentStage, stage);
        return kind === 'primary' ? 0 : kind === 'reopen' ? 1 : 2;
      };
      return rank(a) - rank(b);
    });

  const startAction = (stage: ApplicationStage) => {
    if (stage === 'OFFERED' && onOpenOfferModal) {
      onOpenOfferModal();
    } else if (stage === 'INTERVIEW_SCHEDULED' && onScheduleInterview) {
      onScheduleInterview();
    } else {
      setTarget(stage);
    }
  };

  const close = () => {
    if (submitting) return;
    setTarget(null);
    setNote('');
  };

  const permanentlyDelete = async () => {
    setDeleting(true);
    try {
      await deleteRecruiterApplication(token, applicationId);
      toast.success('Đã xóa hồ sơ ứng tuyển. Ứng viên có thể ứng tuyển lại.');
      setDeleteOpen(false);
      try {
        await onUpdated();
      } catch {
        toast.warning('Đã xóa hồ sơ nhưng chưa thể tải lại danh sách.');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể xóa hồ sơ ứng tuyển');
    } finally {
      setDeleting(false);
    }
  };

  const submit = async () => {
    if (!target) return;
    if (noteRequired(currentStage, target) && !note.trim()) {
      toast.error('Vui lòng nhập lý do cho thay đổi trạng thái này.');
      return;
    }

    setSubmitting(true);
    try {
      await updateApplicationStage(token, applicationId, {
        targetStage: target,
        expectedStage: currentStage,
        note: note.trim() || undefined,
        hrNotes: currentHrNotes === undefined ? hrNotes.trim() || undefined : hrNotes.trim(),
      });
      toast.success(`Đã chuyển hồ sơ sang “${applicationStageLabels[target]}”.`);
      setTarget(null);
      setNote('');
      try {
        await onUpdated();
      } catch {
        toast.warning('Đã lưu quyết định nhưng chưa thể tải lại danh sách.');
      }
    } catch (error) {
      if (error instanceof RecruiterApiError && error.status === 409) {
        toast.error('Hồ sơ vừa được người khác cập nhật. Dữ liệu sẽ được tải lại.');
        try {
          await onUpdated();
        } catch {
          toast.warning('Vui lòng tải lại trang để xem trạng thái mới nhất.');
        }
      } else {
        toast.error(error instanceof Error ? error.message : 'Không thể cập nhật hồ sơ');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {visibleTransitions.map((stage) => {
          const kind = getStageActionKind(currentStage, stage);
          return (
            <button
              key={stage}
              type="button"
              onClick={() => startAction(stage)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
                kind === 'reject'
                  ? 'border-rose-300 bg-white text-rose-700 hover:bg-rose-50'
                  : kind === 'reopen'
                    ? 'border-blue-300 bg-white text-blue-700 hover:bg-blue-50'
                    : 'border-[#2563EB] bg-[#2563EB] text-white shadow-sm hover:bg-[#1D4ED8]'
              }`}
            >
              {kind === 'reject' && <X aria-hidden="true" className="size-3.5" />}
              {stage === 'INTERVIEW_SCHEDULED'
                ? '📅 Lên lịch phỏng vấn'
                : stage === 'OFFERED'
                  ? '🎁 Soạn Thảo Offer'
                  : getStageActionLabel(currentStage, stage)}
            </button>
          );
        })}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Thao tác khác với đơn ứng tuyển"
              className="inline-flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <MoreHorizontal aria-hidden="true" className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {backTransitions.map((stage) => (
              <DropdownMenuItem key={stage} onSelect={() => startAction(stage)}>
                {getStageActionLabel(currentStage, stage)}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => setDeleteOpen(true)} className="text-rose-700 focus:text-rose-700">
              <Trash2 aria-hidden="true" /> Xóa đơn ứng tuyển
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {target && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
                  Cập nhật quy trình
                </p>
                <h3 className="mt-1 text-lg font-extrabold text-slate-900">
                  {getStageActionTitle(currentStage, target, candidateName)}
                </h3>
                <p className="mt-1 text-xs font-medium text-slate-500">
                  {applicationStageLabels[currentStage]} → {applicationStageLabels[target]}
                </p>
              </div>
              <button type="button" onClick={close} className="rounded-lg p-2 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <label className="mt-5 block text-sm font-bold text-slate-700">
              Lý do {noteRequired(currentStage, target) ? '*' : '(không bắt buộc)'}
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={1000}
                rows={3}
                className="mt-2 w-full resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                placeholder="Ghi lại lý do để phục vụ audit..."
              />
            </label>

            <label className="mt-4 block text-sm font-bold text-slate-700">
              Ghi chú nội bộ HR
              <textarea
                value={hrNotes}
                onChange={(event) => setHrNotes(event.target.value)}
                maxLength={5000}
                rows={3}
                className="mt-2 w-full resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                placeholder="Chỉ recruiter nhìn thấy ghi chú này."
              />
            </label>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={close}
                disabled={submitting}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={submitting}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50 ${
                  target === 'REJECTED'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {target === 'REJECTED' ? 'Từ chối hồ sơ' : 'Xác nhận'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteOpen && (
        <dialog
          ref={deleteDialog}
          role="alertdialog"
          aria-labelledby={deleteTitleId}
          aria-describedby={deleteDescriptionId}
          onCancel={(event) => {
            event.preventDefault();
            if (!deleting) setDeleteOpen(false);
          }}
          className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-2xl border border-rose-200 bg-white p-5 shadow-2xl backdrop:bg-slate-950/60"
        >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="rounded-xl bg-rose-100 p-2 text-rose-700">
                  <TriangleAlert className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-rose-600">
                    Thao tác không thể hoàn tác
                  </p>
                  <h3 id={deleteTitleId} className="mt-1 text-lg font-extrabold text-slate-900">
                    Xóa vĩnh viễn đơn ứng tuyển?
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteOpen(false)}
                disabled={deleting}
                aria-label="Đóng xác nhận xóa"
                className="rounded-lg p-2 hover:bg-slate-100 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p id={deleteDescriptionId} className="mt-4 break-words text-sm leading-6 text-slate-600">
              Đơn ứng tuyển{candidateName ? <> của <strong>{candidateName}</strong></> : ' này'} và các kết quả AI, lịch phỏng vấn, lịch sử trạng thái cùng thông báo liên quan sẽ bị xóa. Ứng viên có thể ứng tuyển lại tin này.
            </p>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setDeleteOpen(false)}
                disabled={deleting}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Giữ lại
              </button>
              <button
                type="button"
                onClick={permanentlyDelete}
                disabled={deleting}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                Xóa vĩnh viễn
              </button>
            </div>
        </dialog>
      )}
    </>
  );
}
