'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles, Bot } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { setAuthIntent } from '@/lib/auth-intent';

interface AiMatchTeaserCardProps {
  jobId: string;
  jobTitle: string;
  companyName: string;
}

export function AiMatchTeaserCard({
  jobId,
  jobTitle,
  companyName,
}: AiMatchTeaserCardProps) {
  const router = useRouter();

  const handleOpenAi = () => {
    const returnUrl =
      typeof window !== 'undefined' ? window.location.pathname : `/candidate/jobs/${jobId}`;
    setAuthIntent({
      action: 'AI_CV_MATCH',
      jobId,
      jobTitle,
      companyName,
      returnUrl,
    });
    router.push(`/login?next=${encodeURIComponent(returnUrl)}`);
  };

  return (
    <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-[#EFF6FF] via-blue-50/50 to-white p-5 text-[#1F2937] shadow-xs">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB]">
        <Sparkles className="size-4" />
        <span>Khám phá công nghệ AI</span>
      </div>
      <h3 className="mt-2 text-sm font-extrabold text-[#1F2937]">
        CV của bạn phù hợp bao nhiêu % với vị trí này?
      </h3>
      <p className="mt-1 text-xs text-slate-600 leading-relaxed">
        Đăng nhập hoặc tạo tài khoản ứng viên để hệ thống AI phân tích kỹ năng, tính điểm tương thích và gợi ý bộ câu hỏi phỏng vấn thử.
      </p>
      <Button
        type="button"
        onClick={handleOpenAi}
        size="sm"
        className="mt-3.5 w-full bg-[#2563EB] hover:bg-[#1d4ed8] text-white font-bold text-xs rounded-xl shadow-xs transition"
      >
        <Bot className="size-3.5 mr-1.5" />
        Kiểm tra độ phù hợp bằng AI
      </Button>
    </div>
  );
}
