import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  ArrowLeft,
  BadgeCheck,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  Clock3,
  GraduationCap,
  MapPin,
  WalletCards,
  FileText,
  ShieldCheck,
  Users,
  Flame,
  ExternalLink,
} from 'lucide-react';
import { CompanyLogo } from '@/components/candidate/company-logo';
import { Button } from '@/components/ui/button';
import { CandidateApiError, getCandidateJobDetail } from '@/lib/candidate-api';
import {
  employmentTypeLabels,
  experienceLevelLabels,
  formatJobDate,
  formatSalary,
  workingModelLabels,
} from '@/lib/job-display';
import { createClient } from '@/lib/supabase/server';
import { ApplyButton } from '@/components/candidate/apply-button';
import { BookmarkButton } from '@/components/candidate/BookmarkButton';
import { AiMatchTeaserCard } from '@/components/candidate/AiMatchTeaserCard';
import { CandidatePremiumActions } from '@/components/candidate/CandidatePremiumActions';
import { applicationStageLabels, applicationStageStyles } from '@/lib/application-stage';
import { BackToListButton } from '@/components/candidate/BackToListButton';

export const dynamic = 'force-dynamic';

export default async function CandidateJobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  let job;
  try {
    job = await getCandidateJobDetail(session?.access_token, id);
  } catch (error) {
    if (error instanceof CandidateApiError && error.status === 404) notFound();
    throw error;
  }

  const companyName = job.company?.name ?? 'Công ty tuyển dụng';
  const isAuthenticated = Boolean(session?.access_token);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10 pb-32 sm:pb-16 font-sans">
      <BackToListButton />

      {/* Job Header Banner */}
      <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 shadow-sm">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <CompanyLogo
            name={companyName}
            logoUrl={job.company?.logoUrl}
            className="size-16 rounded-2xl border-slate-200 bg-slate-50 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold text-[#2563EB]">{companyName}</p>
              {job.company?.isVerified && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
                  <ShieldCheck className="size-3.5" />
                  Doanh nghiệp xác thực
                </span>
              )}
              {job.isHot && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 border border-amber-200">
                  <Flame className="size-3.5 text-amber-600" />
                  Tuyển gấp
                </span>
              )}
            </div>

            <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-[#1F2937] sm:text-3xl">
              {job.title}
            </h1>
            {job.jobCode && (
              <p className="mt-1 text-xs font-semibold tracking-wide text-slate-500">Mã tin: {job.jobCode}</p>
            )}

            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
              <span className="flex items-center gap-2">
                <MapPin className="size-4 text-[#2563EB]" strokeWidth={1.8} />
                {job.location ?? 'Chưa cập nhật'}
              </span>
              <span className="flex items-center gap-2">
                <BriefcaseBusiness className="size-4 text-[#2563EB]" strokeWidth={1.8} />
                {workingModelLabels[job.workingModel]}
              </span>
              <span className="flex items-center gap-2">
                <Clock3 className="size-4 text-[#2563EB]" strokeWidth={1.8} />
                Đăng ngày {formatJobDate(job.publishedAt)}
              </span>
              {typeof job.applicantCount === 'number' && (
                <span className="flex items-center gap-2 font-medium text-slate-700">
                  <Users className="size-4 text-[#2563EB]" strokeWidth={1.8} />
                  {job.applicantCount > 0 ? `${job.applicantCount} ứng viên đã nộp đơn` : 'Chưa có ứng viên'}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Main Content Column */}
        <main className="space-y-6">
          <JobSection title="Mô tả công việc" content={job.description} />
          <JobSection title="Yêu cầu công việc" content={job.requirements} />
          <JobSection title="Quyền lợi & Phúc lợi" content={job.benefits} />

          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
            <h2 className="text-lg font-bold text-[#1F2937]">Kỹ năng cần thiết</h2>
            {job.skills.length > 0 ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {job.skills.map((skill) => (
                  <div
                    key={skill.id}
                    className="flex items-start gap-3 rounded-xl bg-slate-50 border border-slate-100 px-4 py-3"
                  >
                    <CheckCircle2
                      className="mt-0.5 size-4 shrink-0 text-[#2563EB]"
                      strokeWidth={1.8}
                    />
                    <div>
                      <p className="text-sm font-semibold text-[#1F2937]">{skill.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {requirementLabel(skill.requirementType)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-500">
                Nhà tuyển dụng chưa cung cấp danh sách kỹ năng cụ thể.
              </p>
            )}
          </section>

          {job.certificates.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
              <h2 className="text-lg font-bold text-[#1F2937]">Chứng chỉ ưu tiên</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {job.certificates.map((certificate) => (
                  <div
                    key={certificate.id}
                    className="flex items-start gap-3 rounded-xl border border-slate-200 px-4 py-3"
                  >
                    <BadgeCheck className="mt-0.5 size-5 shrink-0 text-[#2563EB]" strokeWidth={1.8} />
                    <div>
                      <p className="text-sm font-semibold text-[#1F2937]">{certificate.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {requirementLabel(certificate.requirementType)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {job.requiresProofOfWork && (
            <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5 sm:p-6 shadow-sm">
              <div className="flex items-center gap-2 text-amber-900 font-bold">
                <FileText className="size-5 text-amber-700" />
                <h2>Yêu cầu Bằng chứng năng lực (Proof of Work)</h2>
              </div>
              <p className="mt-2 text-sm text-amber-800 leading-relaxed">
                Vị trí này yêu cầu ứng viên cung cấp liên kết chứng minh năng lực thực tế (loại hình:{' '}
                <strong className="uppercase">{job.proofOfWorkType ?? 'Portfolio'}</strong>). Bạn có thể đính kèm đường dẫn khi bấm nộp hồ sơ.
              </p>
            </section>
          )}

          {/* Company Information Card */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-[#1F2937]">{companyName}</h2>
                  {job.company?.isVerified && (
                    <span title="Đã xác thực" className="inline-flex">
                      <ShieldCheck className="size-5 text-[#2563EB]" />
                    </span>
                  )}
                </div>
                {job.company?.address && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                    <MapPin className="size-3.5 text-slate-400 shrink-0" />
                    <span>{job.company.address}</span>
                  </p>
                )}
              </div>
              {job.company?.website && (
                <a
                  href={
                    job.company.website.startsWith('http')
                      ? job.company.website
                      : `https://${job.company.website}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline shrink-0"
                >
                  Website công ty
                  <ExternalLink className="size-3.5" />
                </a>
              )}
            </div>
            {job.company?.description && (
              <p className="mt-3.5 text-xs leading-relaxed text-slate-600 whitespace-pre-line border-t border-slate-100 pt-3">
                {job.company.description}
              </p>
            )}
          </section>

          {/* Similar Jobs Section */}
          {job.similarJobs && job.similarJobs.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
              <h2 className="text-lg font-bold text-[#1F2937]">Việc làm tương tự cùng lĩnh vực</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {job.similarJobs.map((simJob) => (
                  <Link
                    key={simJob.id}
                    href={`/candidate/jobs/${simJob.id}`}
                    className="group rounded-xl border border-slate-200 p-4 hover:border-blue-200 hover:bg-[#EFF6FF]/40 transition flex flex-col justify-between"
                  >
                    <div>
                      <p className="text-xs text-slate-500 truncate">
                        {simJob.company?.name || 'Doanh nghiệp'}
                      </p>
                      <h3 className="mt-1 text-sm font-bold text-[#1F2937] group-hover:text-[#2563EB] line-clamp-1">
                        {simJob.title}
                      </h3>
                      <p className="mt-2 text-xs font-extrabold text-[#2563EB]">
                        {formatSalary(simJob.minSalary, simJob.maxSalary, simJob.currency)}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400 border-t border-slate-100 pt-2">
                      <span>{simJob.location || 'Toàn quốc'}</span>
                      <span className="text-[#2563EB] font-semibold group-hover:underline">
                        Xem chi tiết &rarr;
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </main>

        {/* Sidebar Column */}
        <aside className="space-y-5 lg:sticky lg:top-24">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-bold text-[#1F2937]">Thông tin vị trí</h2>
            <dl className="mt-4 space-y-4">
              <JobFact
                icon={<WalletCards />}
                label="Mức lương"
                value={formatSalary(job.minSalary, job.maxSalary, job.currency)}
              />
              <JobFact
                icon={<BriefcaseBusiness />}
                label="Loại hình làm việc"
                value={employmentTypeLabels[job.employmentType]}
              />
              <JobFact
                icon={<GraduationCap />}
                label="Cấp bậc kinh nghiệm"
                value={experienceLevelLabels[job.experienceLevel] ?? job.experienceLevel}
              />
              <JobFact
                icon={<CalendarDays />}
                label="Hạn nộp hồ sơ"
                value={job.expiryDate ? formatJobDate(job.expiryDate) : 'Không giới hạn'}
              />
              {typeof job.applicantCount === 'number' && (
                <JobFact
                  icon={<Users />}
                  label="Số lượng ứng viên"
                  value={job.applicantCount > 0 ? `${job.applicantCount} hồ sơ` : 'Chưa có hồ sơ'}
                />
              )}
            </dl>
          </section>

          <section className="rounded-2xl border border-blue-100 bg-[#EFF6FF]/60 p-5 shadow-sm">
            <h2 className="font-bold text-[#1F2937]">
              {job.hasApplied ? 'Trạng thái ứng tuyển' : 'Ứng tuyển vị trí này'}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              {job.hasApplied
                ? job.application?.processingStatus === 'COMPLETED'
                  ? 'Hồ sơ đã được tiếp nhận và phân tích. Quyết định cuối cùng thuộc nhà tuyển dụng.'
                  : 'Hồ sơ đã được tiếp nhận và đang được xử lý.'
                : 'Bạn đã sẵn sàng cho vị trí này? Bấm nút nộp hồ sơ để kết nối trực tiếp với nhà tuyển dụng.'}
            </p>
            {job.application && (
              <span
                className={`mt-3 inline-flex rounded-full border px-3 py-1 text-xs font-bold ${
                  applicationStageStyles[job.application.currentStage]
                }`}
              >
                {applicationStageLabels[job.application.currentStage]}
              </span>
            )}

            <div className="mt-3 space-y-2">
              <ApplyButton
                jobId={job.id}
                hasApplied={job.hasApplied}
                jobTitle={job.title}
                companyName={companyName}
                requiresProofOfWork={job.requiresProofOfWork}
                proofOfWorkType={job.proofOfWorkType}
                isAuthenticated={isAuthenticated}
              />

              <BookmarkButton
                jobId={job.id}
                jobTitle={job.title}
                companyName={companyName}
                isAuthenticated={isAuthenticated}
                variant="button"
              />
            </div>

            {isAuthenticated ? (
              <div className="mt-3 border-t border-slate-200/80 pt-3">
                <CandidatePremiumActions
                  key={job.id}
                  jobId={job.id}
                  applicationId={job.application?.id}
                  hasApplied={job.hasApplied}
                />
              </div>
            ) : (
              <div className="mt-4 border-t border-slate-200/80 pt-4">
                <AiMatchTeaserCard
                  jobId={job.id}
                  jobTitle={job.title}
                  companyName={companyName}
                />
              </div>
            )}
          </section>
        </aside>
      </div>

      {/* Mobile Sticky Bottom Apply Bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 p-3.5 backdrop-blur-md lg:hidden shadow-xl pb-[max(14px,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-[#1F2937]">{job.title}</p>
            <p className="text-xs font-extrabold text-[#2563EB]">
              {formatSalary(job.minSalary, job.maxSalary, job.currency)}
            </p>
          </div>
          <div className="shrink-0 w-36">
            <ApplyButton
              jobId={job.id}
              hasApplied={job.hasApplied}
              jobTitle={job.title}
              companyName={companyName}
              requiresProofOfWork={job.requiresProofOfWork}
              proofOfWorkType={job.proofOfWorkType}
              isAuthenticated={isAuthenticated}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function JobSection({ title, content }: { title: string; content: string | null }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
      <h2 className="text-lg font-bold text-[#1F2937]">{title}</h2>
      <p className="mt-3 whitespace-pre-line text-sm leading-7 text-slate-600">
        {content?.trim() || 'Nhà tuyển dụng chưa cập nhật nội dung này.'}
      </p>
    </section>
  );
}

function JobFact({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 text-[#2563EB] [&_svg]:size-4 [&_svg]:stroke-[1.8]">{icon}</span>
      <div>
        <dt className="text-xs font-medium text-slate-500">{label}</dt>
        <dd className="mt-0.5 text-sm font-semibold text-[#1F2937]">{value}</dd>
      </div>
    </div>
  );
}

function requirementLabel(value: string) {
  if (value === 'MANDATORY') return 'Bắt buộc';
  if (value === 'PREFERRED') return 'Ưu tiên';
  return 'Điểm cộng';
}
