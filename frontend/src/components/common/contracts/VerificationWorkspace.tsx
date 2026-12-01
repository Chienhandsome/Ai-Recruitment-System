'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { ContractData } from '@/lib/contract-api';
import { ContractDocumentView } from './ContractDocumentView';

type Kind = 'CANDIDATE' | 'COMPANY' | 'SIGNER';
type Status = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';
type RecordView = {
  id: string;
  kind: Kind;
  status: Status;
  legalName: string;
  registration?: string;
  authority?: string;
  expiresAt?: string;
  reason?: string;
  scopeKey?: string;
  submittedById?: string;
};
type OwnStatus = { latest: RecordView | null; verified: boolean };

const statusLabels: Record<Status, string> = {
  PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối', REVOKED: 'Đã thu hồi',
};
const kindLabels: Record<Kind, string> = {
  CANDIDATE: 'Xác minh danh tính', COMPANY: 'Xác minh doanh nghiệp', SIGNER: 'Xác minh quyền ký',
};
const kindGuides: Record<Kind, { intro: string; documents: string[] }> = {
  CANDIDATE: {
    intro: 'Bạn cần xác minh danh tính một lần để có thể ký hợp đồng lao động điện tử.',
    documents: [
      'Ảnh chụp hoặc bản scan CCCD/CMND/hộ chiếu còn hiệu lực (rõ cả hai mặt nếu có).',
      'Tên pháp lý nhập bên dưới phải trùng khớp với tên trên giấy tờ.',
    ],
  },
  COMPANY: {
    intro: 'Xác minh doanh nghiệp để công ty của bạn được phép phát hành hợp đồng lao động trên hệ thống.',
    documents: [
      'Giấy chứng nhận đăng ký doanh nghiệp hoặc giấy phép kinh doanh (bản scan rõ nét).',
      'Mã số thuế/mã doanh nghiệp nhập bên dưới phải trùng khớp với giấy tờ.',
    ],
  },
  SIGNER: {
    intro: 'Xác minh người được phép ký hợp đồng thay mặt doanh nghiệp.',
    documents: [
      'Người đại diện theo pháp luật: giấy tờ thể hiện chức danh đại diện (ví dụ giấy chứng nhận đăng ký doanh nghiệp).',
      'Người được ủy quyền: giấy ủy quyền còn hiệu lực, có chữ ký và con dấu; ghi rõ ngày hết hạn nếu có.',
    ],
  },
};
const statusBadge: Record<Status, string> = {
  PENDING: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-rose-100 text-rose-800',
  REVOKED: 'bg-slate-200 text-slate-700',
};
const inputClass = 'block w-full rounded-md border border-slate-300 bg-white p-2';
const buttonClass = 'rounded-md bg-slate-900 px-4 py-2 text-white disabled:opacity-50';

async function request<T>(path: string, init?: RequestInit, resource = "contract-verification", responseType: "json" | "blob" = "json"): Promise<T> {
  const { data: { session } } = await createClient().auth.getSession();
  if (!session) throw new Error('Vui lòng đăng nhập để tiếp tục.');
  const base = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${session.access_token}`);
  const response = await fetch(`${base.replace(/\/$/, '')}/${resource}/${path}`, { ...init, headers, cache: 'no-store' });
  if (response.ok && responseType === 'blob') return await response.blob() as T;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(Array.isArray(body.message) ? body.message.join(' ') : body.message || 'Yêu cầu thất bại.');
  return body as T;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Yêu cầu thất bại.';
}

function VerificationForm({ kind }: { kind: Kind }) {
  const [state, setState] = useState<OwnStatus>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState('');
  const refresh = useCallback(async () => {
    try {
      setState(await request<OwnStatus>(`mine/${kind}`));
    } catch (error) {
      setError(errorText(error));
    }
  }, [kind]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    const file = body.get('file');
    if (!(file instanceof File) || file.size === 0) {
      setError('Vui lòng chọn tệp tài liệu (PDF, PNG hoặc JPEG) trước khi gửi.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Tệp vượt quá 10 MB. Vui lòng chọn tệp nhỏ hơn.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await request(`mine/${kind}`, { method: 'POST', body });
      form.reset();
      setFileName('');
      await refresh();
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{kindLabels[kind]}</h2>
        {state && (
          <span role="status" className={`rounded-full px-3 py-1 text-xs font-bold ${state.latest ? statusBadge[state.latest.status] : 'bg-slate-100 text-slate-600'}`}>
            {state.latest ? statusLabels[state.latest.status] : 'Chưa nộp'}
            {state.verified && ' · Đang có hiệu lực'}
          </span>
        )}
      </div>
      <p className="text-sm text-slate-600">{kindGuides[kind].intro}</p>
      <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
        <p className="font-semibold">Giấy tờ cần chuẩn bị</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {kindGuides[kind].documents.map((item) => <li key={item}>{item}</li>)}
        </ul>
        <p className="mt-2 text-xs text-slate-500">Quy trình: nộp hồ sơ → quản trị viên đối chiếu (thường trong 1–2 ngày làm việc) → nhận kết quả tại đây.</p>
      </div>
      {state?.latest?.status === 'PENDING' && <p className="text-sm text-amber-700">Hồ sơ của bạn đang chờ duyệt. Bạn có thể nộp lại sau khi có kết quả.</p>}
      {state?.verified && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          Hồ sơ đã được duyệt và đang có hiệu lực. Bạn không cần nộp lại.
        </p>
      )}
      {state?.latest?.reason && (
        state.latest.status === 'APPROVED'
          ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">Ghi chú của quản trị viên: {state.latest.reason}</p>
          : <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">Lý do từ chối/thu hồi: {state.latest.reason}</p>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
          {/liên kết tài khoản với doanh nghiệp/i.test(error) && (
            <span className="mt-1 block text-sm text-slate-700">
              Hãy vào Hồ sơ cá nhân → mục Công ty để liên kết doanh nghiệp, sau đó quay lại trang này.
            </span>
          )}
        </p>
      )}
      {state && state.latest?.status !== 'PENDING' && (
        <details open={!state.verified} className="group/resubmit">
        {state.verified && (
          <summary className="cursor-pointer text-sm font-medium text-blue-700 hover:underline">Cập nhật hồ sơ khác</summary>
        )}
        <form className="mt-3 space-y-3" onSubmit={submit}>
          <label className="block">Tên pháp lý<input className={inputClass} name="legalName" required maxLength={200} /></label>
          {kind === 'COMPANY' && <label className="block">Mã số thuế hoặc mã doanh nghiệp<input className={inputClass} name="registration" required maxLength={40} /></label>}
          {kind === 'SIGNER' && <>
            <label className="block">Căn cứ ký<select className={inputClass} name="authority"><option value="REPRESENTATIVE">Người đại diện</option><option value="DELEGATE">Được ủy quyền</option></select></label>
            <label className="block">Ngày hết hạn (nếu có)<input className={inputClass} name="expiresAt" type="date" /></label>
          </>}
          <label className="block">Tài liệu PDF, PNG hoặc JPEG, tối đa 10 MB
            <input className="sr-only" name="file" type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(event) => setFileName(event.target.files?.[0]?.name ?? '')} />
            <span className="mt-1 flex items-center gap-3">
              <span className="cursor-pointer rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">Chọn tệp</span>
              <span className="truncate text-sm text-slate-500">{fileName || 'Chưa chọn tệp nào'}</span>
            </span>
          </label>
          <button className={buttonClass} disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi hồ sơ'}</button>
        </form>
        </details>
      )}
    </section>
  );
}

export function VerificationWorkspace({ recruiter = false }: { recruiter?: boolean }) {
  return <main className="mx-auto max-w-3xl space-y-5 p-6">
    <a href={recruiter ? '/recruiter/dashboard' : '/candidate/dashboard'} className="text-sm text-blue-700 hover:underline">← Quay lại {recruiter ? 'Dashboard nhà tuyển dụng' : 'Tổng quan'}</a>
    <h1 className="text-2xl font-semibold">Xác minh để ký hợp đồng</h1>
    <p className="text-sm text-slate-600">Xác minh giúp hợp đồng lao động được ký an toàn và có giá trị pháp lý. Chỉ cần thực hiện một lần cho mỗi loại hồ sơ.</p>
    {recruiter ? <><VerificationForm kind="COMPANY" /><VerificationForm kind="SIGNER" /></> : <VerificationForm kind="CANDIDATE" />}
  </main>;
}

export function VerificationAdminWorkspace() {
  const [status, setStatus] = useState<Status>('PENDING');
  const [records, setRecords] = useState<RecordView[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setRecords(await request<RecordView[]>(`admin/queue?status=${status}`));
    } catch (error) {
      setError(errorText(error));
    }
  }, [status]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function review(event: FormEvent<HTMLFormElement>, record: RecordView) {
    event.preventDefault();
    const decision = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
    const reason = new FormData(event.currentTarget).get('reason');
    if (!decision) return;
    setBusy(true);
    setError('');
    try {
      await request(`admin/${record.id}/${decision}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }),
      });
      await refresh();
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function documentLink(id: string) {
    setError('');
    try {
      const { url } = await request<{ url: string }>(`admin/${id}/document`);
      window.location.assign(url);
    } catch (error) {
      setError(errorText(error));
    }
  }

  return <main className="space-y-5 p-6">
    <h1 className="text-2xl font-semibold">Duyệt xác minh hợp đồng</h1>
    <PendingScans />
    <label className="block max-w-xs">Trạng thái<select className={inputClass} value={status} onChange={(event) => { setRecords([]); setStatus(event.target.value as Status); }}>
      {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {!records.length && <p>Không có hồ sơ trong danh sách này.</p>}
    {records.map((record) => <section key={record.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold">{record.legalName} · {kindLabels[record.kind]}</h2>
      <p className="break-all text-sm text-slate-600">{record.scopeKey} · Người nộp {record.submittedById}</p>
      {record.registration && <p>Mã doanh nghiệp {record.registration}</p>}
      {record.authority && <p>{record.authority === 'DELEGATE' ? 'Được ủy quyền' : 'Người đại diện'}{record.expiresAt && ` · Hết hạn ${new Date(record.expiresAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`}</p>}
      {record.reason && <p>{record.reason}</p>}
      <button type="button" className="text-blue-700 underline" onClick={() => void documentLink(record.id)}>Tải tài liệu để đối chiếu</button>
      {(record.status === 'PENDING' || record.status === 'APPROVED') && <form className="space-y-2" onSubmit={(event) => void review(event, record)}>
        <label className="block">Lý do khi từ chối hoặc thu hồi<input className={inputClass} name="reason" maxLength={500} /></label>
        <div className="flex flex-wrap gap-2">
          {record.status === 'PENDING' ? <>
            <button className={buttonClass} value="APPROVED" disabled={busy}>Duyệt</button>
            <button className={buttonClass} value="REJECTED" disabled={busy}>Từ chối</button>
          </> : <button className={buttonClass} value="REVOKED" disabled={busy}>Thu hồi</button>}
        </div>
      </form>}
    </section>)}
  </main>;
}

type PendingScan = {
  id: string; contractId: string; contractNumber: string; performedByUserId: string;
  candidateName: string; signerName: string; companyName: string;
  pageCount: number; version: number;
};

function PendingScans() {
  const [scans, setScans] = useState<PendingScan[]>([]);
  const [comparison, setComparison] = useState<{ scanId: string; contract: ContractData }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setScans(await request<PendingScan[]>('admin/scans/pending', undefined, 'contracts'));
    } catch (error) {
      setError(errorText(error));
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function openComparison(scan: PendingScan) {
    setError('');
    setComparison(undefined);
    try {
      const { contract } = await request<{ contract: ContractData }>(scan.contractId, undefined, 'contracts');
      if (contract.version !== scan.version || contract.status !== 'APPROVED') {
        throw new Error('Hợp đồng đã thay đổi. Hãy từ chối bản scan và yêu cầu HR nộp lại.');
      }
      setComparison({ scanId: scan.id, contract });
    } catch (error) {
      setError(errorText(error));
    }
  }

  async function openPage(scan: PendingScan, page: number) {
    setError('');
    try {
      const file = await request<Blob>(`admin/scans/${scan.id}/${scan.contractId}/${page}`, undefined, 'contracts', 'blob');
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${scan.contractNumber}-${page}.${file.type === 'application/pdf' ? 'pdf' : file.type.split('/')[1] || 'bin'}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setError(errorText(error));
    }
  }

  async function decide(event: FormEvent<HTMLFormElement>, scan: PendingScan) {
    event.preventDefault();
    const choice = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
    const reason = new FormData(event.currentTarget).get('reason');
    if (!choice) return;
    if (choice === 'reject' && (typeof reason !== 'string' || !reason.trim())) {
      setError('Vui lòng nhập lý do để HR biết cần sửa gì khi nộp lại.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await request(`admin/scans/${scan.id}/decision`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved: choice === 'approve', reason }),
      }, 'contracts');
      setComparison(undefined);
      await refresh();
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
    <h2 className="text-lg font-semibold">Bản scan chờ đối chiếu</h2>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {!scans.length && <p>Không có bản scan chờ duyệt.</p>}
    {scans.map((scan) => <div key={scan.id} className="space-y-2 border-t pt-3">
      <p className="font-semibold">{scan.contractNumber} · v{scan.version} · {scan.companyName}</p>
      <p>Đối chiếu chữ ký của {scan.candidateName} và {scan.signerName} trên bản scan.</p>
      <button type="button" className="text-blue-700 underline" onClick={() => {
        if (comparison?.scanId === scan.id) setComparison(undefined);
        else void openComparison(scan);
      }}>{comparison?.scanId === scan.id ? 'Ẩn hợp đồng đã thống nhất' : 'Xem hợp đồng đã thống nhất'}</button>
      {comparison?.scanId === scan.id && (
        <div className="max-h-[65dvh] overflow-auto rounded-lg border border-slate-200">
          <ContractDocumentView contract={comparison.contract} showDownloadButton={false} />
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {Array.from({ length: scan.pageCount }, (_, index) => index + 1).map((page) =>
          <button className="text-blue-700 underline" key={page} onClick={() => void openPage(scan, page)}>Tải trang {page}</button>,
        )}
      </div>
      <form className="space-y-2" onSubmit={(event) => void decide(event, scan)}>
        <label className="block">Lý do khi từ chối<input className={inputClass} name="reason" maxLength={500} /></label>
        <div className="flex gap-2">
          <button className={buttonClass} value="approve" disabled={busy}>Xác nhận đúng người ký</button>
          <button className={buttonClass} value="reject" disabled={busy}>Từ chối</button>
        </div>
      </form>
    </div>)}
  </section>;
}
