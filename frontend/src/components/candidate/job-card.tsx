import Link from 'next/link';
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Flame,
  MapPin,
  ShieldCheck,
  Users,
  WalletCards,
} from 'lucide-react';
import type { CandidateJobSummary } from '@/lib/candidate-api';
import {
  employmentTypeLabels,
  formatJobDate,
  formatSalary,
  workingModelLabels,
} from '@/lib/job-display';
import { CompanyLogo } from '@/components/candidate/company-logo';
import { BookmarkButton } from '@/components/candidate/BookmarkButton';

function matchTone(score: number) {
  if (score >= 80) {
    return {
      label: 'Rất phù hợp',
      className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    };
  }
  if (score >= 50) {
    return {
      label: 'Phù hợp',
      className: 'border-blue-200 bg-blue-50 text-blue-700',
    };
  }
  return {
    label: 'Có thể cân nhắc',
    className: 'border-amber-200 bg-amber-50 text-amber-700',
  };
}

export function JobCard({
  job,
  isAuthenticated = false,
}: {
  job: CandidateJobSummary;
  isAuthenticated?: boolean;
}) {
  const companyName = job.company?.name ?? 'Công ty tuyển dụng';
  const match = typeof job.matchScore === 'number' ? matchTone(job.matchScore) : null;

  return (
    <article className="group flex h-full min-h-[360px] min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_12px_35px_-32px_rgba(15,23,42,0.75)] transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-[0_22px_48px_-34px_rgba(37,99,235,0.5)] motion-reduce:transform-none sm:p-6">
      <div className="flex items-start gap-3.5">
        <CompanyLogo
          name={companyName}
          logoUrl={job.company?.logoUrl}
          className="size-12 rounded-xl border-slate-200 bg-slate-50 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="min-w-0 truncate text-sm font-medium text-slate-500">{companyName}</p>
              {job.company?.isVerified && (
                <span
                  title="Doanh nghiệp đã xác thực"
                  className="inline-flex shrink-0 text-[#2563EB]"
                >
                  <ShieldCheck className="size-4" />
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {job.isHot && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
                  <Flame className="size-3 text-amber-600" />
                  Tuyển gấp
                </span>
              )}
              <BookmarkButton
                jobId={job.id}
                jobTitle={job.title}
                companyName={companyName}
                isAuthenticated={isAuthenticated}
                variant="icon"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 mt-1">
            <Link
              href={`/candidate/jobs/${job.id}`}
              className="line-clamp-2 block text-lg font-bold leading-[1.35] tracking-[-0.015em] text-slate-950 outline-none transition-colors hover:text-[#1D4ED8] focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-[#2563EB] sm:text-xl xl:min-h-[3.4rem]"
            >
              {job.title}
            </Link>
          </div>

          {match && typeof job.matchScore === 'number' && job.matchScore > 0 && (
            <div className="mt-1">
              <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-xs font-semibold ${match.className}`}>
                <span>Độ phù hợp AI:</span>
                <span className="font-mono">{job.matchScore}%</span>
                <span className="hidden sm:inline">({match.label})</span>
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-x-5 gap-y-3 border-y border-slate-100 py-4 text-sm text-slate-600 sm:grid-cols-2">
        <span className="flex min-w-0 items-center gap-2.5">
          <MapPin className="size-4 shrink-0 text-[#2563EB]" strokeWidth={1.8} />
          <span className="truncate">{job.location ?? 'Chưa cập nhật'}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2.5">
          <BriefcaseBusiness className="size-4 shrink-0 text-[#2563EB]" strokeWidth={1.8} />
          <span className="truncate">{workingModelLabels[job.workingModel]}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2.5">
          <WalletCards className="size-4 shrink-0 text-[#2563EB]" strokeWidth={1.8} />
          <span className="truncate font-semibold text-slate-800">
            {formatSalary(job.minSalary, job.maxSalary, job.currency)}
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-2.5">
          <Clock3 className="size-4 shrink-0 text-[#2563EB]" strokeWidth={1.8} />
          <span className="truncate">Đăng {formatJobDate(job.publishedAt)}</span>
        </span>
      </div>

      {job.matchedSkills && job.matchedSkills.length > 0 && (
        <div className="mt-4 flex items-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-xs font-medium text-[#1D4ED8]">
          <CheckCircle2 className="size-4 shrink-0" strokeWidth={1.8} />
          <span className="truncate">
            Kỹ năng khớp: <strong className="font-semibold">{job.matchedSkills.join(', ')}</strong>
          </span>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#1D4ED8]">
          {employmentTypeLabels[job.employmentType]}
        </span>
        {job.category && (
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
            {job.category.name}
          </span>
        )}
        {job.skills.slice(0, 2).map((skill) => (
          <span
            key={skill.id}
            className="max-w-full truncate rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600"
          >
            {skill.name}
          </span>
        ))}
        {job.skills.length > 2 && (
          <span className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-500">
            +{job.skills.length - 2}
          </span>
        )}
      </div>

      <div className="mt-auto flex items-center justify-between gap-4 pt-5 border-t border-slate-100">
        <div className="flex flex-col gap-0.5 text-xs text-slate-500">
          <p className="flex items-center gap-1.5">
            <CalendarDays className="size-3.5 shrink-0" strokeWidth={1.8} />
            <span className="truncate">
              Hạn nộp {job.expiryDate ? formatJobDate(job.expiryDate) : 'không giới hạn'}
            </span>
          </p>
          {typeof job.applicantCount === 'number' && (
            <p className="flex items-center gap-1.5 text-slate-400">
              <Users className="size-3.5 shrink-0" />
              <span>{job.applicantCount > 0 ? `${job.applicantCount} hồ sơ đã nộp` : 'Chưa có hồ sơ'}</span>
            </p>
          )}
        </div>
        <Link
          href={`/candidate/jobs/${job.id}`}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-[#1D4ED8] outline-none transition-[background-color,transform] hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-[#2563EB] active:translate-y-px"
        >
          Xem vị trí
          <ArrowUpRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none" strokeWidth={1.8} />
        </Link>
      </div>
    </article>
  );
}
