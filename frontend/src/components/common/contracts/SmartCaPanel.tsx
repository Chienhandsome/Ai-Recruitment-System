'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, ExternalLink, FileText, KeyRound, Link2, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { requestSmartCa } from '@/lib/contract-api';

const primary = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer';
const secondary = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer';
const ghost = 'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-slate-600 transition-colors hover:bg-white hover:text-slate-900 disabled:opacity-50 cursor-pointer';

const statusLabels: Record<string, string> = {
  SUBMITTING: 'Đang gửi', PENDING: 'Chờ xác nhận trên app',
  NEEDS_RECONCILIATION: 'Cần đối soát', SUCCESS: 'Đã ký',
  REJECTED: 'Từ chối ký', EXPIRED: 'Hết hạn', FAILED: 'Ký thất bại',
};
const statusTone: Record<string, string> = {
  SUCCESS: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  SUBMITTING: 'border-amber-200 bg-amber-50 text-amber-700',
  PENDING: 'border-amber-200 bg-amber-50 text-amber-700',
  NEEDS_RECONCILIATION: 'border-amber-200 bg-amber-50 text-amber-700',
  REJECTED: 'border-rose-200 bg-rose-50 text-rose-700',
  EXPIRED: 'border-rose-200 bg-rose-50 text-rose-700',
  FAILED: 'border-rose-200 bg-rose-50 text-rose-700',
};
type Attempt = { id: string; side: string; status: string };
type Signing = { side: string | null; userId: string | null; contractStatus: string; mock?: boolean; attempts: Attempt[] };
type Certificate = { id: string; fingerprint: string; subject: string; validTo: string; approved: boolean };
type Authorization = { url: string; fields: Record<string, string> };

function PartyStatus({ label, status }: { label: string; status?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-bold ${statusTone[status ?? ''] ?? 'border-slate-200 bg-white text-slate-600'}`}>
      {status === 'SUCCESS' && <CheckCircle2 className="size-3" />}
      {label}: {statusLabels[status ?? ''] ?? 'Chưa ký'}
    </span>
  );
}

function Step({ index, title, done, children }: { index: number; title: string; done?: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-2xs font-black ${done ? 'bg-emerald-600 text-white' : 'bg-blue-100 text-[#2563EB]'}`}>
        {done ? <CheckCircle2 className="size-3.5" /> : index}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-xs font-bold text-slate-800">{title}</p>
        {children}
      </div>
    </li>
  );
}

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
  const hint = !signing ? null
    : current?.status === 'SUCCESS' ? 'Bạn đã ký xong phần của mình.'
    : waiting ? 'Mở app VNPT SmartCA trên điện thoại để xác nhận giao dịch, sau đó bấm “Kiểm tra lại”.'
    : signing.side === 'CANDIDATE' && employer?.status !== 'SUCCESS' ? 'Doanh nghiệp ký trước, bạn sẽ ký sau khi doanh nghiệp hoàn tất.'
    : !signing.side ? 'Bạn có thể theo dõi tiến độ ký của hai bên tại đây.'
    : null;

  return (
    <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-white text-[#2563EB] shadow-2xs">
            <ShieldCheck className="size-4" />
          </span>
          <h3 className="text-sm font-bold text-slate-900">Ký số VNPT SmartCA</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
          <PartyStatus label="Doanh nghiệp" status={employer?.status} />
          <PartyStatus label="Ứng viên" status={candidate?.status} />
        </div>
      </div>
      {signing?.mock && (
        <p role="note" className="rounded-lg border-2 border-amber-500 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          GIẢ LẬP: đang ký qua máy chủ SmartCA giả lập dùng để demo đồ án, không phải VNPT. Chữ ký không có giá trị pháp lý.
        </p>
      )}

      {hint && <p className="text-xs text-slate-600">{hint}</p>}
      {[employer, candidate].map(attempt => attempt?.status === 'NEEDS_RECONCILIATION' && (
        <p key={attempt.id} className="break-all rounded-lg bg-white px-3 py-2 text-xs text-slate-600">Mã lượt ký để đối soát · <span className="font-mono">{attempt.id}</span></p>
      ))}
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">{error}</p>}

      {(canStart || canRefreshAttempt) && (
        <ol className="space-y-3 rounded-lg border border-blue-100 bg-white p-3">
          <Step index={1} title="Đăng nhập tài khoản VNPT SmartCA" done={certificates.length > 0}>
            <div className="flex flex-wrap gap-2">
              {!authorization ? (
                <button type="button" className={primary} disabled={busy} onClick={() => void run(async () => {
                  setAuthorization(await requestSmartCa<Authorization>(token, `${contractId}/connect`, { method: 'POST' }));
                })}>
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />}
                  Chuẩn bị kết nối SmartCA
                </button>
              ) : (
                <form action={authorization.url} method="post" target="_blank" rel="noopener">
                  {Object.entries(authorization.fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
                  <button type="submit" className={primary}><ExternalLink className="size-3.5" />Mở trang đăng nhập SmartCA</button>
                </form>
              )}
              {authorization && (
                <button type="button" className={ghost} disabled={busy} onClick={() => void run(async () => {
                  setAuthorization(await requestSmartCa<Authorization>(token, `${contractId}/connect`, { method: 'POST' }));
                })}><RefreshCw className="size-3.5" />Tạo lại liên kết</button>
              )}
            </div>
            {authorization && <p className="text-2xs text-slate-500">Trang VNPT mở ở tab mới. Đăng nhập, đồng ý cấp quyền rồi quay lại đây.</p>}
          </Step>

          {canStart && (
            <Step index={2} title="Lấy chứng thư số" done={certificates.length > 0}>
              <button type="button" className={secondary} disabled={busy} onClick={() => void run(async () => {
                setCertificates(await requestSmartCa<Certificate[]>(token, `${contractId}/credentials`));
              })}>
                <RefreshCw className="size-3.5" />
                {certificates.length > 0 ? 'Tải lại danh sách chứng thư' : 'Lấy chứng thư sau khi đăng nhập'}
              </button>
            </Step>
          )}

          {canStart && certificates.length > 0 && (
            <Step index={3} title="Chọn chứng thư và gửi yêu cầu ký">
              <select value={credentialId} onChange={event => setCredentialId(event.target.value)} aria-label="Chứng thư" className="block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800">
                <option value="">Chọn chứng thư đã được duyệt</option>
                {certificates.map(cert => <option key={cert.id} value={cert.id} disabled={!cert.approved}>{cert.subject} {cert.approved ? '' : '(chưa duyệt)'}</option>)}
              </select>
              {certificates.some(cert => !cert.approved) && (
                <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-2xs text-amber-900">
                  <p className="font-bold">Chứng thư cần admin duyệt trước khi dùng. Gửi admin các mã sau:</p>
                  {signing?.userId && <p className="break-all">ID tài khoản · <span className="font-mono">{signing.userId}</span></p>}
                  {certificates.filter(cert => !cert.approved).map(cert => (
                    <p key={cert.id} className="break-all">Mã chứng thư · <span className="font-mono">{cert.fingerprint}</span></p>
                  ))}
                </div>
              )}
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input type="checkbox" className="mt-0.5" checked={accepted} onChange={event => setAccepted(event.target.checked)} />
                Tôi đã xem đúng bản PDF, đồng ý điều khoản hợp đồng và đồng ý ký số bằng SmartCA.
              </label>
              <button type="button" disabled={busy || !credentialId || !accepted} className={primary} onClick={() => void run(async () => {
                await requestSmartCa(token, `${contractId}/attempts`, {
                  method: 'POST', body: JSON.stringify({ credentialId, accepted }),
                });
                await reload();
              })}>Gửi yêu cầu ký</button>
            </Step>
          )}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-1 border-t border-blue-100 pt-2">
        <button type="button" className={ghost} disabled={busy} onClick={() => void run(async () => {
          const result = await requestSmartCa<{ url: string }>(token, `${contractId}/pdf`);
          setPdfUrl(result.url);
        })}><Link2 className="size-3.5" />{pdfUrl ? 'Làm mới liên kết PDF' : 'Lấy liên kết PDF dùng để ký'}</button>
        {pdfUrl && <a className={ghost} href={pdfUrl} target="_blank" rel="noreferrer"><FileText className="size-3.5" />Mở PDF dùng để ký</a>}
        <button type="button" className={ghost} disabled={busy} onClick={() => void run(async () => {
          if (canRefreshAttempt) {
            await requestSmartCa<Attempt>(token, `${contractId}/attempts/${current.id}/refresh`, { method: 'POST' });
          }
          const updated = await reload();
          if (updated.contractStatus === 'SIGNED' || (canRefreshAttempt &&
              updated.attempts.some(attempt => attempt.id === current.id && attempt.status === 'SUCCESS'))) {
            setPdfUrl('');
            await onSigned?.();
          }
        })}><RefreshCw className="size-3.5" />Kiểm tra lại</button>
      </div>
    </section>
  );
}
