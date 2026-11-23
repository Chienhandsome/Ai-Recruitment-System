"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, ChevronDown, Loader2, MoreHorizontal, Search } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { deleteAdminJob, fetchAdminJobs, updateAdminJobStatus, type AdminJobData } from "@/lib/admin-api";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { employmentTypeLabels, experienceLevelLabels, formatSalary, workingModelLabels } from "@/lib/job-display";
import { createClient } from "@/lib/supabase/client";

const filters = [
  ["ALL", "Tất cả"], ["PENDING_REVIEW", "Chờ duyệt"], ["DRAFT", "Bản nháp"],
  ["CHANGES_REQUESTED", "Cần chỉnh sửa"], ["PUBLISHED", "Đang hiển thị"],
  ["PAUSED", "Tạm dừng"], ["CLOSED", "Đã đóng"],
] as const;
const statusLabels: Record<string, string> = { ...Object.fromEntries(filters), ARCHIVED: "Đã lưu trữ" };
const statusColors: Record<string, string> = {
  PUBLISHED: "bg-emerald-50 text-emerald-800",
  PENDING_REVIEW: "bg-amber-50 text-amber-900",
  CHANGES_REQUESTED: "bg-amber-50 text-amber-900",
};
const neutralButton = "min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primaryButton = "min-h-10 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50";
const destructiveButton = "min-h-10 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50";
const reasonLimit = 500;
const displayDate = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const displayTime = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh",
});

const actions = {
  PUBLISHED: { label: "Duyệt và đăng", description: "Tin sẽ được công khai để ứng viên xem và nộp hồ sơ.", success: "Đã công khai tin.", needsReason: false },
  CHANGES_REQUESTED: { label: "Yêu cầu chỉnh sửa", description: "HR sẽ thấy lý do và có thể sửa tin rồi gửi duyệt lại.", success: "Đã gửi yêu cầu chỉnh sửa cho HR.", needsReason: true },
  PAUSED: { label: "Khóa tin", description: "Tin sẽ ngừng hiển thị và dừng nhận hồ sơ mới.", success: "Đã khóa tin.", needsReason: true },
  CLOSED: { label: "Đóng tin", description: "Tin sẽ ngừng hiển thị và dừng nhận hồ sơ mới.", success: "Đã đóng tin.", needsReason: true },
  DRAFT: { label: "Gỡ khóa về bản nháp", description: "HR có thể chỉnh sửa và gửi tin duyệt lại.", success: "Đã gỡ khóa. Tin đã về bản nháp.", needsReason: false },
  DELETE: { label: "Xóa vĩnh viễn", description: "Tin sẽ bị xóa khỏi hệ thống. Thao tác này không thể hoàn tác.", success: "Đã xóa tin.", needsReason: false },
} as const;
type Action = keyof typeof actions;
type Selection = { job: AdminJobData; action: Action };

async function getAuthToken() {
  const { data } = await createClient().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Phiên đăng nhập quản trị đã hết hạn.");
  return token;
}

function JobCard({ job, onAction }: { job: AdminJobData; onAction: (action: Action) => void }) {
  const waiting = job.status === "PENDING_REVIEW" && !job.moderationLockedAt;
  const canLock = !job.moderationLockedAt && job.status === "PUBLISHED";
  const canClose = !job.moderationLockedAt && (job.status === "PUBLISHED" || job.status === "PAUSED");
  const employment = employmentTypeLabels[job.employmentType as keyof typeof employmentTypeLabels];
  const model = workingModelLabels[job.workingModel as keyof typeof workingModelLabels];
  const experience = experienceLevelLabels[job.experienceLevel];
  const experienceSummary = [experience, job.requiredExperienceYears != null ? `${job.requiredExperienceYears} năm` : null]
    .filter(Boolean).join(" · ");

  return (
    <article className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <header className="space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="font-mono text-xs font-medium text-slate-500">{job.jobCode}</p>
            <h2 className="break-words text-lg font-semibold text-slate-950">{job.title}</h2>
            <p className={job.company ? "text-sm text-slate-700" : "text-sm font-medium text-amber-800"}>
              {job.company ?? "Chưa liên kết doanh nghiệp"}
            </p>
          </div>
          <span className={`rounded-md px-2.5 py-1 text-xs font-semibold ${job.moderationLockedAt
            ? "bg-rose-50 text-rose-800"
            : statusColors[job.status] ?? "bg-slate-100 text-slate-700"}`}>
            {job.moderationLockedAt ? "Đã khóa" : statusLabels[job.status] ?? job.status}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm md:grid-cols-3 xl:grid-cols-6">
          {[
            ["Địa điểm", job.location || "Chưa cập nhật"],
            ["Mức lương", formatSalary(job.minSalary ?? null, job.maxSalary ?? null, job.currency || "VND")],
            ["Loại việc làm", employment ?? "Chưa cập nhật"],
            ["Hình thức làm việc", model ?? "Chưa cập nhật"],
            ["Kinh nghiệm", experienceSummary || "Chưa quy định"],
            ["Hạn ứng tuyển", job.expiryDate ? displayDate.format(new Date(job.expiryDate)) : "Chưa đặt hạn"],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 break-words">
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{value}</dd>
            </div>
          ))}
        </dl>

        {(job.submittedAt || job.submittedBy || job.status === "PENDING_REVIEW" || job.status === "CHANGES_REQUESTED") && (
          <dl className="grid gap-x-5 gap-y-2 rounded-lg bg-slate-50 px-3 py-2.5 text-sm sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs text-slate-500">Người gửi duyệt</dt>
              <dd className="break-words text-slate-800">
                {job.submittedBy ? `${job.submittedBy.fullName} · ${job.submittedBy.email}` : "Chưa ghi nhận"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Thời điểm gửi</dt>
              <dd className="text-slate-800">{job.submittedAt ? displayTime.format(new Date(job.submittedAt)) : "Chưa ghi nhận"}</dd>
            </div>
          </dl>
        )}

        {!!job.skills?.length && (
          <ul aria-label="Kỹ năng" className="flex flex-wrap gap-1.5">
            {job.skills.map((skill, i) => (
              <li key={`${skill}-${i}`} className="rounded-md bg-blue-50 px-2 py-1 text-xs font-medium text-blue-800">{skill}</li>
            ))}
          </ul>
        )}
      </header>

      {job.moderationReason && (
        <div className="mx-5 mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <p className="font-semibold">{job.moderationLockedAt ? "Lý do khóa tin" : "Yêu cầu chỉnh sửa gần nhất"}</p>
          <p className="whitespace-pre-wrap break-words">{job.moderationReason}</p>
        </div>
      )}

      <details className="group border-t border-slate-100 p-5 text-sm text-slate-700">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
          <ChevronDown aria-hidden="true" className="size-4 -rotate-90 transition-transform group-open:rotate-0" /> Nội dung tin
        </summary>
        <div className="mt-3 max-w-4xl space-y-3 leading-relaxed">
          <p className="whitespace-pre-wrap break-words">{job.description}</p>
          {job.requirements && <div><h3 className="font-semibold text-slate-900">Yêu cầu</h3><p className="whitespace-pre-wrap break-words">{job.requirements}</p></div>}
          {job.benefits && <div><h3 className="font-semibold text-slate-900">Quyền lợi</h3><p className="whitespace-pre-wrap break-words">{job.benefits}</p></div>}
        </div>
      </details>

      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
        {waiting && <>
          <button type="button" onClick={() => onAction("CHANGES_REQUESTED")} className={neutralButton}>Yêu cầu chỉnh sửa</button>
          <button type="button" onClick={() => onAction("PUBLISHED")} className={primaryButton}>Duyệt và đăng</button>
        </>}
        {job.moderationLockedAt && <button type="button" onClick={() => onAction("DRAFT")} className={neutralButton}>Gỡ khóa về bản nháp</button>}
        {canLock && <button type="button" onClick={() => onAction("PAUSED")} className={neutralButton}>Khóa tin</button>}
        {canClose && <button type="button" onClick={() => onAction("CLOSED")} className={neutralButton}>Đóng tin</button>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={`Thao tác khác cho tin ${job.jobCode}`} className={`${neutralButton} inline-flex min-w-10 items-center justify-center px-2`}>
              <MoreHorizontal aria-hidden="true" className="size-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onAction("DELETE")} className="text-red-700 focus:text-red-700">Xóa vĩnh viễn</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </footer>
    </article>
  );
}

function ReviewDialog({ selection, onClose, onSave }: {
  selection: Selection;
  onClose: () => void;
  onSave: (selection: Selection, reason?: string) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { job, action } = selection;
  const config = actions[action];

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const note = reason.trim();
    if (config.needsReason && !note) {
      setError("Vui lòng nhập lý do.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave(selection, config.needsReason ? note : undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu thay đổi. Vui lòng thử lại.");
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="moderation-dialog-title"
      aria-describedby="moderation-dialog-description"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-auto rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/45"
    >
      <form onSubmit={submit} className="space-y-4 p-5 sm:p-6">
        <div>
          <h2 id="moderation-dialog-title" className="text-lg font-semibold">{config.label}</h2>
          <p className="mt-1 break-words text-sm font-medium text-slate-700">{job.jobCode} · {job.title}</p>
          <p id="moderation-dialog-description" className="mt-2 text-sm text-slate-600">{config.description}</p>
        </div>
        {config.needsReason && (
          <div>
            <label htmlFor="moderation-reason" className="mb-1.5 block text-sm font-semibold">Lý do <span className="font-normal text-slate-500">(bắt buộc)</span></label>
            <Textarea id="moderation-reason" rows={4} autoFocus maxLength={reasonLimit}
              value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)}
              aria-required="true" aria-describedby="moderation-reason-count"
              placeholder={action === "CHANGES_REQUESTED" ? "Ví dụ: Vui lòng thống nhất mức lương trong mô tả và ô Mức lương." : "Nêu lý do để HR biết cách xử lý."}
            />
            <p id="moderation-reason-count" className="mt-1 text-right text-xs text-slate-500">{reason.length}/{reasonLimit}</p>
          </div>
        )}
        {error && <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus={!config.needsReason} onClick={onClose} disabled={busy} className={neutralButton}>Hủy</button>
          <button type="submit" disabled={busy} className={action === "DELETE" ? destructiveButton : primaryButton}>
            {busy ? "Đang lưu…" : action === "CHANGES_REQUESTED" ? "Gửi yêu cầu" : config.label}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function AdminJobsPage() {
  const [jobs, setJobs] = useState<AdminJobData[]>([]);
  const [filter, setFilter] = useState("PENDING_REVIEW");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [totalJobs, setTotalJobs] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        const token = await getAuthToken();
        if (controller.signal.aborted) return;
        const result = await fetchAdminJobs(token, filter, search, page, pageSize, controller.signal);
        if (!controller.signal.aborted) {
          setJobs(result.data);
          if (result.meta) {
            setTotalPages(result.meta.totalPages);
            setTotalJobs(result.meta.total);
          }
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Không thể tải danh sách tin.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [filter, search, refresh, page, pageSize]);

  async function save({ job, action }: Selection, reason?: string) {
    const token = await getAuthToken();
    if (action === "DELETE") await deleteAdminJob(token, job.id);
    else await updateAdminJobStatus(token, job.id, action, reason);
    setSelection(null);
    setSuccess(`${job.jobCode} · ${actions[action].success}`);
    setRefresh((current) => current + 1);
  }

  return (
    <div className="min-w-0 space-y-5">
      <h1 className="text-xl font-bold tracking-tight text-slate-950">Kiểm duyệt tin tuyển dụng</h1>
      <div role="group" aria-label="Lọc theo trạng thái" className="flex flex-wrap gap-1.5">
        {filters.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => { setFilter(id); setPage(1); }}
            className={`rounded-lg border px-3 py-2 text-sm font-medium ${filter === id
              ? "border-blue-200 bg-blue-50 text-blue-800" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={(event) => { event.preventDefault(); setSearch(searchInput.trim()); setPage(1); setRefresh((current) => current + 1); }}
        className="flex flex-wrap items-center gap-2" role="search">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
          <input type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)}
            aria-label="Tìm tin tuyển dụng" placeholder="Tìm theo tiêu đề, mã tin hoặc doanh nghiệp"
            className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900" />
        </div>
        <button type="submit" className={neutralButton}>Tìm kiếm</button>
      </form>
      {success && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{success}</p>}
      {error && <p role="alert" className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800"><AlertCircle aria-hidden="true" className="size-4 shrink-0" />{error}</p>}
      {loading ? (
        <p role="status" className="flex items-center gap-2 py-6 text-sm text-slate-600"><Loader2 aria-hidden="true" className="size-4 animate-spin" /> Đang tải danh sách tin…</p>
      ) : !error && (jobs.length ? (
        <div className="space-y-3">{jobs.map((job) => (
          <JobCard key={job.id} job={job} onAction={(action) => { setSuccess(""); setSelection({ job, action }); }} />
        ))}</div>
      ) : <p className="rounded-lg border border-dashed border-slate-300 p-5 text-sm text-slate-600">
        {filter === "PENDING_REVIEW" && !search ? "Hiện chưa có tin chờ duyệt." : "Không có tin phù hợp với bộ lọc."}
      </p>)}
      {!loading && !error && jobs.length > 0 && (
        <AdminPagination
          currentPage={page}
          totalPages={totalPages}
          totalItems={totalJobs}
          pageSize={pageSize}
          onPageChange={(p) => setPage(p)}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
          }}
        />
      )}
      {selection && <ReviewDialog selection={selection} onClose={() => setSelection(null)} onSave={save} />}
    </div>
  );
}
