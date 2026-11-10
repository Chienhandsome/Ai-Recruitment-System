'use client';

import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Contact, Loader2, LockKeyhole, MapPin, UserRound } from 'lucide-react';
import type { TalentPoolCard } from '@/lib/billing-api';

export function TalentSkills({
  skills,
  skillFilter = '',
}: {
  skills: TalentPoolCard['skills'];
  skillFilter?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const filter = skillFilter.trim().toLowerCase();
  const matches = (name: string) => Boolean(filter) && name.toLowerCase().includes(filter);
  const ordered = filter
    ? [
        ...skills.filter(({ skill }) => matches(skill.name)),
        ...skills.filter(({ skill }) => !matches(skill.name)),
      ]
    : skills;
  return (
    <div className="flex flex-wrap gap-1.5">
      {(expanded ? ordered : ordered.slice(0, 5)).map(({ skill }) => (
        <span
          key={skill.id}
          className={`max-w-full break-words rounded-md border px-2 py-1 text-xs ${
            matches(skill.name)
              ? 'border-blue-200 bg-blue-50 font-semibold text-blue-800'
              : 'border-slate-200 bg-slate-50 font-medium text-slate-700'
          }`}
        >
          {matches(skill.name) && <span className="sr-only">Khớp bộ lọc: </span>}
          {skill.name}
        </span>
      ))}
      {skills.length > 5 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="rounded-md px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          {expanded ? 'Thu gọn' : `+${skills.length - 5} kỹ năng`}
        </button>
      )}
    </div>
  );
}

export function TalentCandidateCard({
  candidate,
  skillFilter,
  busy,
  disabled,
  onView,
  onContact,
}: {
  candidate: TalentPoolCard;
  skillFilter: string;
  busy: boolean;
  disabled: boolean;
  onView: () => void;
  onContact: () => void;
}) {
  return (
    <article className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition-colors hover:border-blue-200">
      <div className="flex items-start gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-600">
          <UserRound className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-sm font-extrabold text-slate-900">
            {candidate.displayName}
          </h3>
          <p className="mt-0.5 break-words text-xs font-medium text-slate-600">
            {candidate.desiredTitle || 'Chưa cập nhật vị trí'}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700">
          <CheckCircle2 className="size-3" />
          <span className="hidden sm:inline">Đang tìm việc</span>
        </span>
      </div>
      {candidate.locationHint && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
          <MapPin className="size-3.5 shrink-0" />
          {candidate.locationHint}
        </p>
      )}
      <div className="mt-4">
        {candidate.skills.length > 0 ? (
          <TalentSkills skills={candidate.skills} skillFilter={skillFilter} />
        ) : (
          <p className="text-xs text-slate-500">Chưa bổ sung kỹ năng</p>
        )}
      </div>
      <div className="mb-4 mt-3 flex-1">
        <p className="line-clamp-2 break-words text-sm leading-5 text-slate-600">
          {candidate.professionalSummary || 'Ứng viên chưa bổ sung giới thiệu.'}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={onView}
          disabled={disabled}
          className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50"
        >
          Xem hồ sơ
          <ArrowUpRight className="size-3.5" />
        </button>
        {candidate.contactUnlocked ? (
          <button
            type="button"
            onClick={onContact}
            disabled={disabled}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-sm font-semibold text-blue-800 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50"
          >
            <Contact aria-hidden="true" className="size-4" />
            Xem liên hệ
          </button>
        ) : (
          <button
            type="button"
            onClick={onContact}
            disabled={disabled}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <LockKeyhole className="size-3.5" />
            )}
            {busy ? 'Đang mở...' : 'Mở liên hệ · 1 lượt'}
          </button>
        )}
      </div>
    </article>
  );
}

export function TalentPoolSkeleton() {
  return (
    <div
      role="status"
      aria-label="Đang tải danh sách ứng viên"
      className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
    >
      {Array.from({ length: 6 }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className="rounded-2xl border border-slate-200 bg-white p-5 motion-safe:animate-pulse"
        >
          <div className="flex gap-3">
            <div className="size-11 rounded-xl bg-slate-100" />
            <div className="flex-1 space-y-2 py-1">
              <div className="h-3 w-1/2 rounded bg-slate-100" />
              <div className="h-3 w-3/4 rounded bg-slate-100" />
            </div>
          </div>
          <div className="my-6 space-y-2">
            <div className="h-3 rounded bg-slate-100" />
            <div className="h-3 rounded bg-slate-100" />
            <div className="h-3 w-2/3 rounded bg-slate-100" />
          </div>
          <div className="flex gap-2">
            <div className="h-6 w-16 rounded bg-slate-100" />
            <div className="h-6 w-20 rounded bg-slate-100" />
          </div>
          <div className="mt-5 h-10 border-t border-slate-100" />
        </div>
      ))}
    </div>
  );
}
