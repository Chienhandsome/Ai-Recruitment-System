import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireProfile } from '@/lib/server-profile';
import { getCandidateDashboard } from '@/lib/candidate-api';
import { CandidateDashboardView } from '@/components/candidate/dashboard/CandidateDashboardView';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tổng quan bảng điều khiển | SmartRecruit AI',
  description: 'Trung tâm tổng hợp tiến trình ứng tuyển, lịch phỏng vấn và độ hoàn thiện hồ sơ ứng viên.',
};

export default async function CandidateDashboardPage() {
  await requireProfile('CANDIDATE');

  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    redirect('/login?next=/candidate/dashboard');
  }

  try {
    const dashboardData = await getCandidateDashboard(session.access_token);
    return <CandidateDashboardView data={dashboardData} token={session.access_token} />;
  } catch (error) {
    return (
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-16 font-sans">
        <div className="max-w-md mx-auto text-center space-y-4 p-8 rounded-2xl bg-white border border-rose-100 shadow-sm">
          <div className="size-12 rounded-2xl bg-rose-50 text-rose-500 mx-auto flex items-center justify-center">
            <AlertCircle className="size-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-800">Không thể tải bảng điều khiển</h2>
          <p className="text-xs text-slate-500">
            {error instanceof Error ? error.message : 'Đã có lỗi xảy ra khi đồng bộ dữ liệu. Vui lòng thử lại.'}
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Button asChild size="sm" className="rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold">
              <Link href="/candidate/dashboard">
                <RefreshCw className="size-3.5 mr-1.5" />
                Thử lại
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="rounded-xl text-xs font-semibold">
              <Link href="/candidate">Đi đến danh sách việc làm</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
