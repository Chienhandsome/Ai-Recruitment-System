import Link from 'next/link';
import { AI_INTERVIEW_QUOTA_SHORT } from "@/lib/ai-interview-quota-copy";
import { Check } from 'lucide-react';
import { PublicHeader } from '@/components/layout/public-header';
import { PublicFooter } from '@/components/layout/public-footer';
import { Button } from '@/components/ui/button';
import { listBillingPackages, type ServicePackage } from '@/lib/billing-api';
import { formatMoney } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Bảng giá dịch vụ | SmartRecruit AI' };

async function loadPackages(audience: 'CANDIDATE' | 'EMPLOYER'): Promise<ServicePackage[]> {
  try {
    return (await listBillingPackages(audience))
      .filter((pkg) => pkg.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  } catch {
    return [];
  }
}

function featureList(pkg: ServicePackage): string[] {
  const items: string[] = [];
  if (pkg.maxActiveJobs) items.push(`Tối đa ${pkg.maxActiveJobs} tin đang mở`);
  if (pkg.cvUnlockQuota > 0) items.push(`${pkg.cvUnlockQuota} lượt mở khóa CV mỗi chu kỳ`);
  if (pkg.talentPoolAccess) items.push('Kho ứng viên (Talent Pool)');
  if (pkg.recruitmentStats) items.push('Thống kê tuyển dụng');
  if (pkg.advancedFilters) items.push('Bộ lọc nâng cao');
  if (pkg.aiRanking) items.push('Xếp hạng ứng viên bằng AI');
  if (pkg.jobSeekingAccess) items.push('Chế độ tìm việc chủ động');
  if (pkg.jdFitAnalysis) items.push(`AI phân tích CV–JD (${pkg.jdFitQuota ?? 0} lượt/chu kỳ)`);
  if (pkg.aiMockInterview) items.push(`Luyện phỏng vấn với AI (${pkg.mockInterviewQuota ?? 0} lượt/chu kỳ, ${AI_INTERVIEW_QUOTA_SHORT})`);
  if (pkg.cvImproveSuggestions) items.push('Gợi ý cải thiện CV');
  return items;
}

function PackageGrid({
  title,
  packages,
  ctaHref,
}: {
  title: string;
  packages: ServicePackage[];
  ctaHref: string;
}) {
  return (
    <section className="mt-12">
      <h2 className="text-xl font-extrabold text-slate-950">{title}</h2>
      {packages.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">Hiện chưa có gói nào được công bố.</p>
      ) : (
        <div className="mt-5 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {packages.map((pkg) => (
            <div
              key={pkg.id}
              className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
            >
              <h3 className="text-lg font-bold text-slate-950">{pkg.name}</h3>
              {pkg.description && <p className="mt-1 text-sm text-slate-600">{pkg.description}</p>}
              <p className="mt-4 text-2xl font-extrabold text-[#2563EB]">
                {pkg.priceVnd > 0 ? formatMoney(pkg.priceVnd) : 'Miễn phí'}
                {pkg.durationDays ? (
                  <span className="text-sm font-medium text-slate-500"> / {pkg.durationDays} ngày</span>
                ) : null}
              </p>
              <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-700">
                {featureList(pkg).map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                    {item}
                  </li>
                ))}
              </ul>
              <Button asChild className="mt-5">
                <Link href={ctaHref}>Bắt đầu</Link>
              </Button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default async function PricingPage() {
  const [candidatePackages, employerPackages] = await Promise.all([
    loadPackages('CANDIDATE'),
    loadPackages('EMPLOYER'),
  ]);
  return (
    <>
      <PublicHeader />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <h1 className="text-3xl font-extrabold text-slate-950">Bảng giá dịch vụ</h1>
        <p className="mt-2 text-sm text-slate-600">
          Chọn gói phù hợp với nhu cầu của bạn. Có thể nâng cấp bất kỳ lúc nào sau khi đăng nhập.
        </p>
        <PackageGrid title="Dành cho ứng viên" packages={candidatePackages} ctaHref="/register/candidate" />
        <PackageGrid
          title="Dành cho nhà tuyển dụng"
          packages={employerPackages}
          ctaHref="/register/recruiter"
        />
      </main>
      <PublicFooter />
    </>
  );
}
