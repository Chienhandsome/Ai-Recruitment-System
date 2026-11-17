import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, BriefcaseBusiness, FileCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { type CandidateApplicationStage, getMyApplications } from '@/lib/candidate-api';
import { createClient } from '@/lib/supabase/server';
import { requireProfile } from '@/lib/server-profile';
import { ApplicationsWorkspace } from '@/components/candidate/applications/ApplicationsWorkspace';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Theo dõi đơn ứng tuyển | SmartRecruit AI',
  description: 'Trung tâm theo dõi tiến trình ứng tuyển, lịch phỏng vấn và nhận đề nghị việc làm.',
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CandidateApplicationsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const rawApplicationId = first(params.applicationId);
  const applicationId =
    rawApplicationId &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      rawApplicationId,
    )
      ? rawApplicationId
      : undefined;

  const rawStage = first(params.stage);
  const stage = rawStage as CandidateApplicationStage | undefined;
  const parsedPage = Number(first(params.page));
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  await requireProfile('CANDIDATE');
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) redirect('/login');

  // Fetch applications for the master-detail workspace
  const applications = await getMyApplications(session.access_token, {
    stage,
    page,
    limit: 50,
  });

  const now = Date.now();

  return (
    <div className="min-h-full bg-[#F8FAFC]">
      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Workspace Top Header Strip */}
        <header className="overflow-hidden rounded-2xl border border-[#BFDBFE]/80 bg-gradient-to-br from-[#EFF6FF] via-white to-white p-5 sm:p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-white/90 px-3 py-1 text-xs font-bold text-[#2563EB]">
                <BriefcaseBusiness className="size-3.5" strokeWidth={2} />
                {applications.meta.total} hồ sơ ứng tuyển
              </div>
              <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#1F2937] sm:text-3xl">
                Không gian theo dõi ứng tuyển
              </h1>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                Theo dõi tiến độ xét duyệt thời gian thực, quản lý lịch phỏng vấn và phản hồi thư mời nhận việc.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Button asChild variant="outline" size="sm" className="border-slate-200 font-semibold">
                <Link href="/candidate/contracts">
                  <FileCheck className="mr-1.5 size-4 text-[#2563EB]" />
                  Quản lý hợp đồng
                </Link>
              </Button>
              <Button asChild size="sm" className="bg-[#2563EB] hover:bg-[#1D4ED8] font-semibold text-white">
                <Link href="/candidate">
                  Tìm việc khác
                  <ArrowRight className="ml-1.5 size-4" />
                </Link>
              </Button>
            </div>
          </div>
        </header>

        {/* Master-Detail Interactive Workspace */}
        <ApplicationsWorkspace
          initialApplications={applications.data}
          initialMeta={applications.meta}
          initialSelectedId={applicationId}
          token={session.access_token}
          now={now}
        />
      </div>
    </div>
  );
}
