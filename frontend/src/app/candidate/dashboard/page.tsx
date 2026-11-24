import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireProfile } from '@/lib/server-profile';
import { CandidateApiError, getCandidateDashboard } from '@/lib/candidate-api';
import { CandidateDashboardView } from '@/components/candidate/dashboard/CandidateDashboardView';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tổng quan bảng điều khiển | SmartRecruit AI',
  description: 'Trung tâm tổng hợp tiến trình ứng tuyển, lịch phỏng vấn và độ hoàn thiện hồ sơ ứng viên.',
};

/**
 * Message shown to the candidate. Technical details ("fetch failed", stack
 * traces, upstream messages) only go to the server log.
 */
function dashboardErrorMessage(error: unknown): string {
  if (error instanceof CandidateApiError) {
    if (error.status === 403) {
      return 'Tài khoản của bạn hiện không có quyền xem bảng điều khiển này.';
    }
    if (error.status === 429) {
      return 'Bạn thao tác hơi nhanh. Vui lòng đợi vài giây rồi thử lại.';
    }
    if (error.status >= 500) {
      return 'Máy chủ đang gặp sự cố tạm thời. Vui lòng thử lại sau ít phút.';
    }
    return 'Không thể tải dữ liệu bảng điều khiển. Vui lòng thử lại.';
  }
  // fetch() rejects with a TypeError when the API cannot be reached at all.
  return 'Không kết nối được tới máy chủ. Vui lòng kiểm tra mạng hoặc thử lại sau ít phút.';
}

export default async function CandidateDashboardPage() {
  await requireProfile('CANDIDATE');

  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    redirect('/login?next=/candidate/dashboard');
  }

  let dashboardData: Awaited<ReturnType<typeof getCandidateDashboard>>;
  try {
    dashboardData = await getCandidateDashboard(session.access_token);
  } catch (error) {
    if (error instanceof CandidateApiError && error.status === 401) {
      redirect('/login?next=/candidate/dashboard');
    }
    console.error('[candidate-dashboard] failed to load dashboard', error);
    return (
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-16 font-sans">
        <div className="max-w-md mx-auto text-center space-y-4 p-8 rounded-2xl bg-white border border-rose-100 shadow-sm">
          <div className="size-12 rounded-2xl bg-rose-50 text-rose-500 mx-auto flex items-center justify-center">
            <AlertCircle className="size-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-800">Không thể tải bảng điều khiển</h2>
          <p className="text-sm text-slate-600">{dashboardErrorMessage(error)}</p>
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

  return <CandidateDashboardView data={dashboardData} token={session.access_token} />;
}
