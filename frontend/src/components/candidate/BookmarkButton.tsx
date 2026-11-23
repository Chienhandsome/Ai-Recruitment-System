'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { setAuthIntent } from '@/lib/auth-intent';
import { toast } from 'sonner';

interface BookmarkButtonProps {
  jobId: string;
  jobTitle: string;
  companyName: string;
  isAuthenticated: boolean;
  variant?: 'icon' | 'button';
  className?: string;
}

export function BookmarkButton({
  jobId,
  jobTitle,
  companyName,
  isAuthenticated,
  variant = 'icon',
  className = '',
}: BookmarkButtonProps) {
  const [isSaved, setIsSaved] = useState(false);
  const router = useRouter();

  const handleToggleSave = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isAuthenticated) {
      const returnUrl =
        typeof window !== 'undefined' ? window.location.pathname : `/candidate/jobs/${jobId}`;
      setAuthIntent({
        action: 'SAVE_JOB',
        jobId,
        jobTitle,
        companyName,
        returnUrl,
      });
      router.push(`/login?next=${encodeURIComponent(returnUrl)}`);
      return;
    }

    const nextState = !isSaved;
    setIsSaved(nextState);
    if (nextState) {
      toast.success(`Đã lưu "${jobTitle}" vào danh sách việc làm quan tâm!`);
    } else {
      toast.info(`Đã bỏ lưu việc làm "${jobTitle}".`);
    }
  };

  return (
    <>
      {variant === 'icon' ? (
        <button
          type="button"
          onClick={handleToggleSave}
          title={isSaved ? 'Đã lưu việc làm' : 'Lưu việc làm'}
          aria-label={isSaved ? 'Đã lưu việc làm' : 'Lưu việc làm'}
          className={`rounded-xl border p-2 transition-all ${
            isSaved
              ? 'border-blue-300 bg-[#EFF6FF] text-[#2563EB]'
              : 'border-slate-200 bg-white text-slate-400 hover:border-slate-300 hover:text-[#2563EB]'
          } ${className}`}
        >
          {isSaved ? <BookmarkCheck className="size-4 fill-[#2563EB]" /> : <Bookmark className="size-4" />}
        </button>
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={handleToggleSave}
          className={`w-full font-semibold transition ${
            isSaved
              ? 'border-blue-300 bg-[#EFF6FF] text-[#2563EB] hover:bg-blue-100'
              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
          } ${className}`}
        >
          {isSaved ? (
            <>
              <BookmarkCheck className="mr-2 size-4 fill-[#2563EB]" />
              Đã lưu việc làm
            </>
          ) : (
            <>
              <Bookmark className="mr-2 size-4" />
              Lưu việc làm
            </>
          )}
        </Button>
      )}
    </>
  );
}
