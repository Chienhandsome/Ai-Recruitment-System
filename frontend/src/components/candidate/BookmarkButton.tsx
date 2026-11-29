'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { setAuthIntent } from '@/lib/auth-intent';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { getSavedJobIds, setJobSaved } from '@/lib/candidate-api';

// Một lần tải danh sách id đã lưu cho cả trang (nhiều nút Lưu dùng chung).
let savedIdsPromise: Promise<Set<string>> | null = null;
let savedIdsOwner: string | null = null;
const savedIdsCache = new Set<string>();

async function loadSavedIds(): Promise<Set<string>> {
  const {
    data: { session },
  } = await createClient().auth.getSession();
  const owner = session?.user?.id ?? null;
  if (owner !== savedIdsOwner) {
    // Đổi tài khoản trong cùng tab: bỏ danh sách đã lưu của người trước.
    savedIdsOwner = owner;
    savedIdsCache.clear();
    savedIdsPromise = null;
  }
  if (!savedIdsPromise) {
    savedIdsPromise = (async () => {
      if (!session?.access_token) return savedIdsCache;
      (await getSavedJobIds(session.access_token)).forEach((id) => savedIdsCache.add(id));
      return savedIdsCache;
    })().catch(() => {
      savedIdsPromise = null;
      return savedIdsCache;
    });
  }
  return savedIdsPromise;
}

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
  const [isSaved, setIsSaved] = useState(savedIdsCache.has(jobId));
  const [pending, setPending] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    void loadSavedIds().then((ids) => {
      if (active) setIsSaved(ids.has(jobId));
    });
    return () => {
      active = false;
    };
  }, [isAuthenticated, jobId]);

  const handleToggleSave = async (e: React.MouseEvent) => {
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

    if (pending) return;
    const nextState = !isSaved;
    setPending(true);
    setIsSaved(nextState);
    try {
      const {
        data: { session },
      } = await createClient().auth.getSession();
      if (!session?.access_token) throw new Error('Phiên đăng nhập đã hết hạn.');
      await setJobSaved(session.access_token, jobId, nextState);
      if (nextState) savedIdsCache.add(jobId);
      else savedIdsCache.delete(jobId);
      if (nextState) {
        toast.success(`Đã lưu "${jobTitle}" vào danh sách việc làm quan tâm!`);
      } else {
        toast.info(`Đã bỏ lưu việc làm "${jobTitle}".`);
      }
    } catch (error) {
      setIsSaved(!nextState);
      toast.error(error instanceof Error ? error.message : 'Không thể cập nhật việc làm đã lưu.');
    } finally {
      setPending(false);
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
