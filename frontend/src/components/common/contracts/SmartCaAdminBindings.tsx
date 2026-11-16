'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { requestSmartCa } from '@/lib/contract-api';

export function SmartCaAdminBindings({ token }: { token: string }) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void requestSmartCa<{ enabled: boolean }>(token, 'availability', { signal: controller.signal })
      .then(data => setEnabled(data.enabled)).catch(() => {});
    return () => controller.abort();
  }, [token]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = new FormData(event.currentTarget);
    const approved = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'approve';
    const userId = String(input.get('userId')).trim();
    const fingerprint = String(input.get('fingerprint')).trim();
    setBusy(true);
    setMessage('');
    try {
      await requestSmartCa(token, `admin/bindings/${encodeURIComponent(userId)}`, {
        method: 'POST', body: JSON.stringify({ fingerprint, approved }),
      });
      setFailed(false);
      setMessage(approved ? 'Đã duyệt liên kết chứng thư.' : 'Đã thu hồi liên kết chứng thư.');
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : 'Không thể cập nhật liên kết.');
    } finally {
      setBusy(false);
    }
  }

  async function reconcile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    try {
      await requestSmartCa(token, `admin/reconcile/${encodeURIComponent(String(data.get('attemptId')).trim())}`, {
        method: 'POST', body: JSON.stringify({ tranId: String(data.get('tranId')).trim() }),
      });
      setFailed(false);
      setMessage('VNPT đã xác nhận mã giao dịch. Kiểm tra lại trạng thái hợp đồng.');
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : 'Không thể đối soát lượt ký.');
    } finally {
      setBusy(false);
    }
  }

  if (!enabled) return null;

  return (
    <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Duyệt liên kết chứng thư SmartCA</summary>
      <form onSubmit={save} className="mt-4 space-y-3">
        <p className="text-slate-600">Đối chiếu chứng thư với danh tính và quyền ký đã được xác minh trước khi duyệt.</p>
        <label className="block">ID tài khoản<input name="userId" required className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5" /></label>
        <label className="block">SHA-256 của chứng thư<input name="fingerprint" required pattern="[A-Fa-f0-9]{64}" maxLength={64} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
        <div className="flex gap-2">
          <button type="submit" value="approve" disabled={busy} className="rounded-lg bg-blue-700 px-3 py-2 font-medium text-white">Duyệt liên kết</button>
          <button type="submit" value="revoke" disabled={busy} className="rounded-lg border border-slate-300 px-3 py-2 font-medium">Thu hồi</button>
        </div>
      </form>
      <form onSubmit={reconcile} className="mt-4 space-y-3 border-t border-slate-200 pt-4">
        <p className="font-medium">Đối soát lượt ký</p>
        <label className="block">Mã lượt ký<input name="attemptId" required className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5" /></label>
        <label className="block">Mã giao dịch do VNPT cấp<input name="tranId" required maxLength={200} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5" /></label>
        <button type="submit" disabled={busy} className="rounded-lg border border-slate-300 px-3 py-2 font-medium">Đối soát với VNPT</button>
      </form>
      {message && <p className="mt-3" role={failed ? 'alert' : 'status'}>{message}</p>}
    </details>
  );
}
