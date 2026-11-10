'use client';

import { useState } from 'react';
import { Loader2, LockKeyhole } from 'lucide-react';

export function TalentContactUnlock({
  canUnlock,
  unlocking,
  confirmInitially = false,
  onUnlock,
}: {
  canUnlock: boolean;
  unlocking: boolean;
  confirmInitially?: boolean;
  onUnlock: () => void;
}) {
  const [confirming, setConfirming] = useState(confirmInitially);

  return (
    <div className="space-y-2.5">
      {confirming && (
        <p className="text-sm leading-5 text-slate-700">
          Mở thông tin liên hệ dùng <strong>1 lượt</strong> trong gói của bạn.
          Xem lại hồ sơ này không mất thêm lượt.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!canUnlock || unlocking}
          onClick={() => confirming ? onUnlock() : setConfirming(true)}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600"
        >
          {unlocking
            ? <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            : <LockKeyhole aria-hidden="true" className="size-4" />}
          {unlocking ? 'Đang mở liên hệ…' : confirming ? 'Xác nhận mở · 1 lượt' : 'Mở liên hệ · 1 lượt'}
        </button>
        {confirming && (
          <button
            type="button"
            disabled={unlocking}
            onClick={() => setConfirming(false)}
            className="min-h-10 rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50"
          >
            Hủy
          </button>
        )}
      </div>
    </div>
  );
}
