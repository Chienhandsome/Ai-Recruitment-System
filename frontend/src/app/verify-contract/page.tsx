'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  CheckCircle2,
  Lock,
  ArrowLeft,
  Loader2,
} from 'lucide-react';
import {
  verifyContractPublic,
  type PublicContractVerification,
} from '@/lib/contract-api';

function VerifyContractContent() {
  const searchParams = useSearchParams();
  const initialNumber = searchParams.get('number') || '';

  const [contractNumber, setContractNumber] = useState(initialNumber);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PublicContractVerification | null>(null);

  useEffect(() => {
    if (initialNumber) {
      handleVerify(initialNumber);
    }
  }, [initialNumber]);

  const handleVerify = async (numberToVerify?: string) => {
    const num = (numberToVerify ?? contractNumber).trim();
    if (!num) return;

    setLoading(true);
    try {
      const data = await verifyContractPublic(num);
      setResult(data);
    } catch {
      setResult({
        verified: false,
        message: 'Không thể kết nối đến máy chủ đối soát hợp đồng.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur-md sticky top-0 z-20">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5">
          <Link
            href="/"
            className="flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-[#2563EB] transition"
          >
            <ArrowLeft className="size-4" />
            Về Trang Chủ
          </Link>
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-[#2563EB]" />
            <span className="text-sm font-extrabold text-slate-900 tracking-tight">
              Cổng Tra Cứu & Đối Soát Hợp Đồng Điện Tử
            </span>
          </div>
          <span className="text-2xs font-bold uppercase tracking-wider text-slate-400">
            Hệ Thống Tuyển Dụng AI
          </span>
        </div>
      </header>

      {/* Main Body */}
      <main className="mx-auto max-w-3xl px-4 py-10">
        <div className="text-center">
          <div className="inline-flex size-14 items-center justify-center rounded-2xl bg-blue-100 text-[#2563EB] shadow-sm mb-4">
            <Lock className="size-7" />
          </div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight sm:text-3xl">
            Tra cứu trạng thái hợp đồng lao động
          </h1>
          <p className="mx-auto mt-2 max-w-xl text-xs sm:text-sm text-slate-600 leading-relaxed">
            Nhập mã tra cứu hoặc số hợp đồng để xem trạng thái ký trên hệ thống.
          </p>
        </div>

        {/* Search bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleVerify();
          }}
          className="mt-8 flex items-center gap-2 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm focus-within:border-[#2563EB] focus-within:ring-4 focus-within:ring-blue-100 transition"
        >
          <div className="pl-3 text-slate-400">
            <Search className="size-5" />
          </div>
          <input
            type="text"
            aria-label="Mã tra cứu hoặc số hợp đồng"
            value={contractNumber}
            onChange={(e) => setContractNumber(e.target.value)}
            placeholder="Nhập mã tra cứu hoặc số hợp đồng"
            className="min-w-0 flex-1 bg-transparent px-2 text-sm font-semibold text-slate-900 outline-none placeholder:text-slate-400"
          />
          <button
            type="submit"
            disabled={loading || !contractNumber.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 transition"
          >
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
            Tra Cứu
          </button>
        </form>

        {/* Verification Result Card */}
        {result && (
          <div className="mt-8" aria-live="polite">
            {result.verified ? (
              <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="flex items-center gap-2 text-base font-bold">
                  {result.status === 'CANCELLED' ? (
                    <ShieldAlert className="size-5 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="size-5 text-emerald-600" />
                  )}
                  {result.status === 'CANCELLED' ? 'Hợp đồng đã hủy' : 'Đã ghi nhận ký hoàn tất'}
                </h2>
                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
                  <div><dt className="text-slate-500">Mã hợp đồng</dt><dd>{result.contractNumber}</dd></div>
                  <div>
                    <dt className="text-slate-500">Phương thức</dt>
                    <dd>{{ MANUAL: 'Ký tay', ELECTRONIC: 'Ký điện tử qua OTP', SMARTCA: 'VNPT SmartCA' }[result.signingMethod]}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Thời điểm ghi nhận ký</dt>
                    <dd>{new Date(result.signedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} (UTC+7)</dd>
                  </div>
                </dl>
              </section>
            ) : (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
                <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 mb-3">
                  <ShieldAlert className="size-6" />
                </div>
                <h3 className="text-base font-extrabold text-rose-950">
                  Không Tìm Thấy Hợp Đồng Hoặc Mã Không Hợp Lệ
                </h3>
                <p className="mt-1 text-xs text-rose-700 max-w-md mx-auto">
                  {result.message || 'Mã hợp đồng không tồn tại trên hệ thống lưu trữ.'}
                </p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export default function VerifyContractPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 font-sans">
          <Loader2 className="size-8 animate-spin text-[#2563EB]" />
        </div>
      }
    >
      <VerifyContractContent />
    </Suspense>
  );
}
