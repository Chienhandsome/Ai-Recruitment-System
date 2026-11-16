'use client';

import { useCallback, useEffect, useState } from 'react';
import { requestSmartCa } from '@/lib/contract-api';

const styles = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50';
const statusLabels: Record<string, string> = {
  SUBMITTING: 'Đang gửi', PENDING: 'Chờ xác nhận trên SmartCA',
  NEEDS_RECONCILIATION: 'Cần đối soát với VNPT', SUCCESS: 'Đã ký',
  REJECTED: 'Từ chối ký', EXPIRED: 'Hết hạn', FAILED: 'Ký thất bại',
};
type Attempt = { id: string; side: string; status: string };
type Signing = { side: string | null; userId: string | null; contractStatus: string; attempts: Attempt[] };
type Certificate = { id: string; fingerprint: string; subject: string; validTo: string; approved: boolean };
type Authorization = { url: string; fields: Record<string, string> };

export function SmartCaPanel({ token, contractId, onSigned }: { token: string; contractId: string; onSigned?: () => void | Promise<void> }) {
  const [signing, setSigning] = useState<Signing>();
  const [authorization, setAuthorization] = useState<Authorization>();
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [credentialId, setCredentialId] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const reload = useCallback(async () => {
    const result = await requestSmartCa<Signing>(token, `${contractId}/status`);
    setSigning(result);
    return result;
  }, [contractId, token]);
  useEffect(() => {
    const controller = new AbortController();
    void requestSmartCa<Signing>(token, `${contractId}/status`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setSigning(result); })
      .catch((error: Error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [contractId, token]);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Thao tác SmartCA thất bại.');
    } finally {
      setBusy(false);
    }
  }

  const employer = signing?.attempts.find(attempt => attempt.side === 'EMPLOYER');
  const candidate = signing?.attempts.find(attempt => attempt.side === 'CANDIDATE');
  const current = signing?.side === 'EMPLOYER' ? employer : signing?.side === 'CANDIDATE' ? candidate : undefined;
  const waiting = current && ['SUBMITTING', 'PENDING', 'NEEDS_RECONCILIATION'].includes(current.status);
  const canRefreshAttempt = current?.status === 'PENDING' || current?.status === 'NEEDS_RECONCILIATION';
  const canStart = !!signing?.side && signing?.contractStatus === 'APPROVED'
    && current?.status !== 'SUCCESS' && !waiting
    && (signing.side === 'EMPLOYER' || employer?.status === 'SUCCESS');

  return (
    <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-sm">
      <h3 className="font-semibold text-slate-950">Ký số VNPT SmartCA</h3>
      <p aria-live="polite">Doanh nghiệp: {statusLabels[employer?.status ?? ''] ?? 'Chưa ký'} · Ứng viên: {statusLabels[candidate?.status ?? ''] ?? 'Chưa ký'}</p>
      {[employer, candidate].map(attempt => attempt?.status === 'NEEDS_RECONCILIATION' && (
        <p key={attempt.id} className="break-all text-xs text-slate-600">Mã lượt ký để đối soát · {attempt.id}</p>
      ))}
      {error && <p role="alert" className="text-red-800">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={styles} disabled={busy} onClick={() => void run(async () => {
          const result = await requestSmartCa<{ url: string }>(token, `${contractId}/pdf`);
          setPdfUrl(result.url);
        })}>{pdfUrl ? 'Làm mới liên kết PDF' : 'Lấy liên kết PDF dùng để ký'}</button>
        {pdfUrl && <a className={styles} href={pdfUrl} target="_blank" rel="noreferrer">Mở PDF dùng để ký</a>}
        <button type="button" className={styles} disabled={busy} onClick={() => void run(async () => {
          if (canRefreshAttempt) {
            await requestSmartCa<Attempt>(token, `${contractId}/attempts/${current.id}/refresh`, { method: 'POST' });
          }
          const updated = await reload();
          if (updated.contractStatus === 'SIGNED' || (canRefreshAttempt &&
              updated.attempts.some(attempt => attempt.id === current.id && attempt.status === 'SUCCESS'))) {
            setPdfUrl('');
            await onSigned?.();
          }
        })}>Kiểm tra lại</button>
      </div>
      {(canStart || canRefreshAttempt) && (
        <div className="space-y-2">
          <button type="button" className={styles} disabled={busy} onClick={() => void run(async () => {
            setAuthorization(await requestSmartCa<Authorization>(token, `${contractId}/connect`, { method: 'POST' }));
          })}>Chuẩn bị kết nối SmartCA</button>
          {authorization && (
            <form action={authorization.url} method="post" target="_blank" rel="noopener">
              {Object.entries(authorization.fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
              <button type="submit" className={styles}>Mở trang đăng nhập SmartCA</button>
            </form>
          )}
          {canStart && (
            <button type="button" className={styles} disabled={busy} onClick={() => void run(async () => {
              setCertificates(await requestSmartCa<Certificate[]>(token, `${contractId}/credentials`));
            })}>Lấy chứng thư sau khi đăng nhập</button>
          )}
        </div>
      )}
      {canStart && certificates.length > 0 && (
        <div className="space-y-2">
          <label className="block">Chứng thư
            <select value={credentialId} onChange={event => setCredentialId(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2">
              <option value="">Chọn chứng thư đã duyệt</option>
              {certificates.map(cert => <option key={cert.id} value={cert.id} disabled={!cert.approved}>{cert.subject} {cert.approved ? '' : '(chưa duyệt)'}</option>)}
            </select>
          </label>
          {certificates.some(cert => !cert.approved) && signing?.userId && (
            <p className="break-all text-xs text-slate-600">ID tài khoản để admin đối chiếu · {signing.userId}</p>
          )}
          {certificates.filter(cert => !cert.approved).map(cert => (
            <p key={cert.id} className="break-all text-xs text-slate-600">Mã chứng thư gửi admin đối chiếu · {cert.fingerprint}</p>
          ))}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />
            Tôi đã xem đúng bản PDF, đồng ý điều khoản hợp đồng và đồng ý ký số bằng SmartCA.
          </label>
          <button type="button" disabled={busy || !credentialId || !accepted} className={styles} onClick={() => void run(async () => {
            await requestSmartCa(token, `${contractId}/attempts`, {
              method: 'POST', body: JSON.stringify({ credentialId, accepted }),
            });
            await reload();
          })}>Gửi yêu cầu ký</button>
        </div>
      )}
    </section>
  );
}
