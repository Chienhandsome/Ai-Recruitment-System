import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Bookmark } from 'lucide-react';
import { JobCard } from '@/components/candidate/job-card';
import { Button } from '@/components/ui/button';
import { getSavedJobs } from '@/lib/candidate-api';
import { requireProfile } from '@/lib/server-profile';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Việc đã lưu | SmartRecruit AI' };

export default async function SavedJobsPage() {
  await requireProfile('CANDIDATE');
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) redirect('/login');

  let jobs: Awaited<ReturnType<typeof getSavedJobs>>['data'] = [];
  let failed = false;
  try {
    jobs = (await getSavedJobs(session.access_token)).data;
  } catch {
    failed = true;
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <div className="mb-5 flex items-center gap-2">
        <Bookmark className="size-5 text-[#2563EB]" />
        <h1 className="text-xl font-extrabold text-slate-950">Việc làm đã lưu</h1>
        <span className="text-sm text-slate-500">({jobs.length})</span>
      </div>

      {failed ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          Không thể tải danh sách việc làm đã lưu. Vui lòng thử lại sau.
        </p>
      ) : jobs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm text-slate-600">
            Bạn chưa lưu việc làm nào. Bấm biểu tượng đánh dấu trên một tin tuyển dụng để lưu lại xem sau.
          </p>
          <Button asChild className="mt-4">
            <Link href="/candidate">Khám phá việc làm</Link>
          </Button>
        </div>
      ) : (
        <div className="grid gap-4">
          {jobs.map((job) => (
            <JobCard key={job.id} job={job} isAuthenticated />
          ))}
        </div>
      )}
    </div>
  );
}
