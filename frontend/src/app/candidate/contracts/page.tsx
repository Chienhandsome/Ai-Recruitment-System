import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireProfile } from '@/lib/server-profile';
import { getMyContracts } from '@/lib/contract-api';
import { CandidateContractsPortal } from '@/components/candidate/contracts/CandidateContractsPortal';
import { AlertCircle, RefreshCw, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Quản lý hợp đồng lao động | SmartRecruit AI',
  description: 'Toàn văn hợp đồng lao động điện tử, biên bản niêm phong kiểm toán và cơ chế đối chất bảo hành tuyển dụng.',
};

export default async function CandidateContractsPage() {
  const profile = await requireProfile('CANDIDATE');

  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    redirect('/login?next=/candidate/contracts');
  }

  try {
    const contracts = await getMyContracts(session.access_token);

    return (
      <div className="min-h-full bg-[#F8FAFC]">
        <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <CandidateContractsPortal
            initialContracts={contracts}
            candidateName={profile.fullName || 'Ứng viên'}
            token={session.access_token}
          />
        </div>
      </div>
    );
  } catch (error) {
    return (
      <div className="min-h-full bg-[#F8FAFC]">
        <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="max-w-md mx-auto text-center space-y-4 p-8 rounded-2xl bg-white border border-rose-100 shadow-sm">
            <div className="size-12 rounded-2xl bg-rose-50 text-rose-500 mx-auto flex items-center justify-center">
              <AlertCircle className="size-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-800">Không thể tải danh sách hợp đồng</h2>
            <p className="text-xs text-slate-500">
              {error instanceof Error
                ? error.message
                : 'Đã có lỗi xảy ra khi đồng bộ dữ liệu hợp đồng. Vui lòng thử lại.'}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button
                asChild
                size="sm"
                className="rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold"
              >
                <Link href="/candidate/contracts">
                  <RefreshCw className="size-3.5 mr-1.5" />
                  Thử lại
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="rounded-xl border-slate-200 text-xs">
                <Link href="/candidate/applications">
                  <FileText className="size-3.5 mr-1.5" />
                  Đơn ứng tuyển
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
