'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Check, CheckCircle2, Clock, FileText, Loader2, Star, UploadCloud, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { getMyResumes, setPrimaryResume, uploadResume, type ResumeStatusResponse } from '@/lib/candidate-api';

interface ResumeManagementModalProps {
  currentPrimaryResumeId?: string | null;
  onSuccess?: () => void;
  trigger?: React.ReactNode;
}

export function ResumeManagementModal({
  currentPrimaryResumeId,
  onSuccess,
  trigger,
}: ResumeManagementModalProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [resumes, setResumes] = useState<ResumeStatusResponse[]>([]);
  const [primaryId, setPrimaryId] = useState<string | null>(currentPrimaryResumeId || null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSettingPrimary, setIsSettingPrimary] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const fetchResumes = async () => {
    setIsLoading(true);
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return;

      const list = await getMyResumes(session.access_token);
      setResumes(list);
    } catch {
      toast.error('Không thể tải danh sách CV.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void fetchResumes();
    }
  }, [isOpen]);

  const handleSetPrimary = async (resumeId: string) => {
    setIsSettingPrimary(resumeId);
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        toast.error('Vui lòng đăng nhập lại.');
        return;
      }

      await setPrimaryResume(session.access_token, resumeId);
      setPrimaryId(resumeId);
      toast.success('Đã cập nhật CV chính thành công.');
      onSuccess?.();
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể đặt CV chính.';
      toast.error(msg);
    } finally {
      setIsSettingPrimary(null);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        toast.error('Vui lòng đăng nhập lại.');
        return;
      }

      await uploadResume(session.access_token, file);
      toast.success('Đã tải lên CV thành công. Đang tiến hành phân tích.');
      await fetchResumes();
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Tải lên CV thất bại.';
      toast.error(msg);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  return (
    <>
      {trigger ? (
        <div onClick={() => setIsOpen(true)} className="w-full cursor-pointer">
          {trigger}
        </div>
      ) : (
        <Button
          onClick={() => setIsOpen(true)}
          variant="outline"
          size="sm"
          className="rounded-xl border-blue-200 bg-white text-xs font-bold text-[#2563EB] hover:bg-blue-50"
        >
          <FileText className="mr-1.5 size-3.5" />
          Quản lý danh sách CV
        </Button>
      )}

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="relative flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="size-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
                <FileText className="size-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Quản lý CV ứng tuyển</h3>
                <p className="text-xs text-slate-500">Chọn CV chính để hệ thống tự động sử dụng khi nộp đơn</p>
              </div>
            </div>

            <div className="my-4 flex items-center justify-between rounded-xl border border-dashed border-blue-200 bg-[#F0F7FF] p-3 text-xs">
              <div>
                <p className="font-bold text-slate-900">Thêm CV mới</p>
                <p className="text-[11px] text-slate-500">Hỗ trợ PDF hoặc DOCX (tối đa 10MB)</p>
              </div>
              <label className="cursor-pointer">
                <input
                  type="file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={handleFileUpload}
                  disabled={isUploading}
                  className="hidden"
                />
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-[#1D4ED8]">
                  {isUploading ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Đang tải...
                    </>
                  ) : (
                    <>
                      <UploadCloud className="size-3.5" />
                      Tải tệp lên
                    </>
                  )}
                </span>
              </label>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {isLoading ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  <Loader2 className="mx-auto size-6 animate-spin text-[#2563EB]" />
                  <p className="mt-2">Đang tải danh sách CV...</p>
                </div>
              ) : resumes.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Bạn chưa tải lên CV nào. Nhấn &quot;Tải tệp lên&quot; để bổ sung hồ sơ đầu tiên.
                </div>
              ) : (
                resumes.map((r) => {
                  const isPrimary = r.id === primaryId;
                  const isProcessing = r.parsingStatus === 'PENDING' || r.parsingStatus === 'PROCESSING';
                  const isParsed = r.parsingStatus === 'PARSED';

                  return (
                    <div
                      key={r.id}
                      className={`flex items-center justify-between rounded-xl border p-3.5 transition-all ${
                        isPrimary
                          ? 'border-[#2563EB] bg-[#EFF6FF]/60 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="min-w-0 flex-1 pr-3">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-xs font-bold text-slate-900">{r.originalFileName}</p>
                          {isPrimary && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#2563EB] px-2 py-0.5 text-[10px] font-bold text-white">
                              <Star className="size-2.5 fill-current" />
                              CV chính
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-500">
                          <span>
                            {r.fileSizeBytes ? `${Math.round(r.fileSizeBytes / 1024)} KB` : 'Tệp đính kèm'}
                          </span>
                          <span>•</span>
                          <span>{new Date(r.createdAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</span>
                          <span>•</span>
                          <span
                            className={`font-semibold ${
                              isParsed
                                ? 'text-emerald-600'
                                : isProcessing
                                  ? 'text-amber-600'
                                  : 'text-rose-600'
                            }`}
                          >
                            {isParsed ? 'Đã xử lý' : isProcessing ? 'Đang phân tích' : 'Lỗi'}
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {isPrimary ? (
                          <div className="flex items-center gap-1 text-xs font-bold text-[#2563EB]">
                            <CheckCircle2 className="size-4" />
                            <span>Mặc định</span>
                          </div>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!isParsed || isSettingPrimary === r.id}
                            onClick={() => handleSetPrimary(r.id)}
                            className="h-8 rounded-lg border-slate-200 text-xs font-semibold text-slate-700 hover:border-[#2563EB] hover:text-[#2563EB]"
                          >
                            {isSettingPrimary === r.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              'Đặt làm chính'
                            )}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="mt-4 border-t border-slate-100 pt-3 text-right">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsOpen(false)}
                className="rounded-xl border-slate-200"
              >
                Đóng
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
