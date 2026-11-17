'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { withdrawApplication } from '@/lib/candidate-api';

interface CandidateWithdrawModalProps {
  applicationId: string;
  jobTitle: string;
  token: string;
}

export function CandidateWithdrawModal({
  applicationId,
  jobTitle,
  token,
}: CandidateWithdrawModalProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleWithdraw = async () => {
    setIsSubmitting(true);
    try {
      await withdrawApplication(token, applicationId);
      toast.success('Đã rút hồ sơ ứng tuyển thành công.');
      setIsOpen(false);
      router.refresh();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Không thể rút đơn ứng tuyển.';
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setIsOpen(true)}
        className="text-xs font-semibold text-rose-600 hover:bg-rose-50 hover:text-rose-700"
      >
        <Undo2 className="mr-1.5 size-3.5" />
        Rút đơn
      </Button>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200">
            <button
              type="button"
              onClick={() => !isSubmitting && setIsOpen(false)}
              className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="size-5" />
            </button>

            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                <AlertTriangle className="size-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Xác nhận rút hồ sơ</h3>
                <p className="text-xs text-slate-500">Vị trí: {jobTitle}</p>
              </div>
            </div>

            <p className="mt-4 text-sm text-slate-600 leading-relaxed">
              Bạn có chắc chắn muốn rút hồ sơ ứng tuyển này? Thao tác này sẽ dừng toàn bộ quá trình xem xét hồ sơ và lịch phỏng vấn liên quan.
            </p>

            <div className="mt-6 flex items-center justify-end gap-3">
              <Button
                variant="outline"
                size="sm"
                disabled={isSubmitting}
                onClick={() => setIsOpen(false)}
                className="rounded-xl border-slate-200"
              >
                Hủy bỏ
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={isSubmitting}
                onClick={handleWithdraw}
                className="rounded-xl bg-rose-600 hover:bg-rose-700"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                    Đang xử lý...
                  </>
                ) : (
                  'Xác nhận rút đơn'
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
