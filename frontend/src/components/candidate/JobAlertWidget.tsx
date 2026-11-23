'use client';

import React, { useState } from 'react';
import { Bell, Mail, CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';

export function JobAlertWidget() {
  const [email, setEmail] = useState('');
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !email.includes('@')) {
      toast.error('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }

    setIsLoading(true);
    setTimeout(() => {
      setIsLoading(false);
      setIsSubmitted(true);
      toast.success('Đăng ký nhận thông báo việc làm thành công! Hệ thống sẽ gửi cơ hội việc làm mới nhất đến bạn.');
    }, 600);
  };

  if (isSubmitted) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 text-center">
        <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 mb-2">
          <CheckCircle2 className="size-5" />
        </div>
        <h3 className="text-sm font-bold text-emerald-900">Đã đăng ký nhận bản tin việc làm</h3>
        <p className="mt-1 text-xs text-emerald-700">
          Chúng tôi sẽ thông báo cho <strong className="font-semibold">{email}</strong> khi có vị trí mới phù hợp.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-[#EFF6FF] to-blue-50/60 p-5 shadow-xs">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB]">
        <Bell className="size-4" />
        <span>Nhận thông báo việc làm</span>
      </div>
      <h3 className="mt-2 text-base font-bold text-[#1F2937]">
        Không bỏ lỡ cơ hội nghề nghiệp lý tưởng
      </h3>
      <p className="mt-1 text-xs text-slate-600 leading-relaxed">
        Nhận danh sách việc làm mới nhất từ các nhà tuyển dụng hàng đầu gửi trực tiếp vào hòm thư của bạn mỗi tuần.
      </p>

      <form onSubmit={handleSubmit} className="mt-3.5 space-y-2">
        <div className="relative">
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Địa chỉ email của bạn..."
            required
            className="pl-9 text-xs bg-white border-slate-200 focus-visible:ring-[#2563EB]"
          />
          <Mail className="absolute left-3 top-2.5 size-4 text-slate-400" />
        </div>
        <Button
          type="submit"
          disabled={isLoading}
          size="sm"
          className="w-full bg-[#2563EB] hover:bg-[#1d4ed8] text-white font-bold text-xs rounded-lg py-2 transition"
        >
          {isLoading ? (
            <>
              <Loader2 className="size-3.5 animate-spin mr-1.5" />
              Đang đăng ký...
            </>
          ) : (
            'Đăng ký nhận việc làm mới'
          )}
        </Button>
      </form>
    </div>
  );
}
