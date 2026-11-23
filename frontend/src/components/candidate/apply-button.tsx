'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Send, CheckCircle } from 'lucide-react';
import { ApplyJobModal } from '@/components/candidate/ApplyJobModal';
import { setAuthIntent, inspectAuthIntent, clearAuthIntent } from '@/lib/auth-intent';

interface ApplyButtonProps {
  jobId: string;
  hasApplied?: boolean;
  jobTitle?: string;
  companyName?: string;
  requiresProofOfWork?: boolean;
  proofOfWorkType?: string | null;
  isAuthenticated?: boolean;
}

export function ApplyButton({
  jobId,
  hasApplied,
  jobTitle = 'Vị trí tuyển dụng',
  companyName = 'Công ty tuyển dụng',
  requiresProofOfWork = false,
  proofOfWorkType = 'PORTFOLIO',
  isAuthenticated = true,
}: ApplyButtonProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const router = useRouter();

  // Check pending auth intent on mount or when auth state becomes true
  useEffect(() => {
    if (!isAuthenticated) return;
    const result = inspectAuthIntent();
    if (
      result.status === 'VALID' &&
      result.intent.action === 'APPLY_JOB' &&
      result.intent.jobId === jobId
    ) {
      clearAuthIntent();
      setIsModalOpen(true);
    }
  }, [isAuthenticated, jobId]);

  const handleOpenApply = () => {
    if (!isAuthenticated) {
      const returnUrl =
        typeof window !== 'undefined' ? window.location.pathname : `/candidate/jobs/${jobId}`;
      setAuthIntent({
        action: 'APPLY_JOB',
        jobId,
        jobTitle,
        companyName,
        returnUrl,
      });
      router.push(`/login?next=${encodeURIComponent(returnUrl)}`);
      return;
    }
    setIsModalOpen(true);
  };

  if (hasApplied) {
    return (
      <div className="mt-4 rounded-xl border border-blue-200 bg-[#EFF6FF] p-4 text-center">
        <div className="flex flex-col items-center gap-2">
          <div className="flex size-10 items-center justify-center rounded-full bg-blue-100 text-[#2563EB]">
            <CheckCircle className="size-5" />
          </div>
          <p className="font-semibold text-[#2563EB]">Bạn đã ứng tuyển vị trí này</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Button
        className="mt-4 w-full bg-[#2563EB] hover:bg-[#1d4ed8] text-white active:translate-y-px font-bold shadow-md shadow-blue-500/20"
        onClick={handleOpenApply}
        size="lg"
      >
        <Send className="mr-2 size-4" />
        Ứng tuyển ngay
      </Button>

      {isModalOpen && (
        <ApplyJobModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          jobId={jobId}
          jobTitle={jobTitle}
          companyName={companyName}
          requiresProofOfWork={requiresProofOfWork}
          proofOfWorkType={proofOfWorkType}
          onSuccess={() => {
            router.refresh();
          }}
        />
      )}
    </>
  );
}
