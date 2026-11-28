'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  FileText,
  Eye,
  Send,
  Save,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Calendar,
  Building2,
  DollarSign,
  HelpCircle,
  FileSignature,
  Upload,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  type ContractData,
  type ContractType,
  type ContractSigningMethod,
  createContract,
  updateContract,
  sendContract,
  uploadCustomContractTemplatePdf,
  uploadSmartCaPdf,
  requestSmartCa,
} from '@/lib/contract-api';
import { ContractDocumentView } from '@/components/common/contracts/ContractDocumentView';
import { PolicyQuickViewModal } from '@/components/common/policies/PolicyQuickViewModal';
import { openAuthenticatedBackendFile } from '@/lib/dispute-api';

interface CreateOrEditContractModalProps {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  applicationId: string;
  candidateName: string;
  jobTitle: string;
  offerData?: any;
  existingContract?: ContractData | null;
  /** When true (e.g. status SIGNED), only show the contract document — no edit/save/send. */
  readOnly?: boolean;
  onSuccess: () => void | Promise<void>;
}

export function CreateOrEditContractModal({
  isOpen,
  onClose,
  token,
  applicationId,
  candidateName,
  jobTitle,
  offerData,
  existingContract,
  readOnly = false,
  onSuccess,
}: CreateOrEditContractModalProps) {
  const [activeTab, setActiveTab] = useState<'form' | 'preview'>('form');
  const [submitting, setSubmitting] = useState(false);
  const [sending, setSending] = useState(false);
  const [recruiterAgreedCompliance, setRecruiterAgreedCompliance] = useState(false);
  const [viewingPolicyCode, setViewingPolicyCode] = useState<string | null>(null);

  // Form states
  const [contractType, setContractType] = useState<ContractType>('FIXED_TERM');
  const [smartCaEnabled, setSmartCaEnabled] = useState(false);
  const [signingMethod, setSigningMethod] = useState<ContractSigningMethod>('MANUAL');
  const [salary, setSalary] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [workLocation, setWorkLocation] = useState<string>('');
  const [workingHours, setWorkingHours] = useState<string>('Thứ 2 - Thứ 6 (8h30 - 17h30)');
  const [probationMonths, setProbationMonths] = useState<number>(2);
  const [probationSalaryRate, setProbationSalaryRate] = useState<number>(85);
  const [benefits, setBenefits] = useState<string>('');
  const [customTerms, setCustomTerms] = useState<string>('');
  const [contractPdfUrl, setContractPdfUrl] = useState<string | null>(null);
  const [uploadedPdfName, setUploadedPdfName] = useState<string | null>(null);
  const [uploadingPdf, setUploadingPdf] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      if (existingContract) {
        setContractType(existingContract.contractType);
        setSigningMethod(existingContract.signingMethod);
        setSalary(String(existingContract.salary || ''));
        setStartDate(existingContract.startDate ? existingContract.startDate.split('T')[0] : '');
        setEndDate(existingContract.endDate ? existingContract.endDate.split('T')[0] : '');
        setWorkLocation(existingContract.workLocation || '');
        setWorkingHours(existingContract.workingHours || 'Thứ 2 - Thứ 6 (8h30 - 17h30)');
        setProbationMonths(existingContract.probationPeriodMonths ?? 2);
        setProbationSalaryRate(existingContract.probationSalaryRate ?? 85);
        setBenefits(existingContract.benefits || '');
        setCustomTerms(existingContract.customTerms || '');
        setContractPdfUrl(existingContract.contractPdfUrl ?? null);
        setUploadedPdfName(existingContract.contractPdfUrl ? 'Bản PDF hợp đồng tùy chỉnh' : null);
      } else {
        // Pre-fill from Offer
        setContractType('FIXED_TERM');
        setSigningMethod('MANUAL');
        setSalary(offerData ? String(offerData.salary || '') : '');
        const defaultStart = offerData?.startDate
          ? offerData.startDate.split('T')[0]
          : new Date().toISOString().split('T')[0];
        setStartDate(defaultStart);

        // Default 1 year end date (guard against malformed offer startDate)
        const d = new Date(defaultStart);
        if (!Number.isNaN(d.getTime())) {
          d.setFullYear(d.getFullYear() + 1);
          setEndDate(d.toISOString().split('T')[0]);
        } else {
          setEndDate('');
        }

        setWorkLocation(offerData?.workLocation || '');
        setWorkingHours('Thứ 2 - Thứ 6 (8h30 - 17h30)');
        setProbationMonths(2);
        setProbationSalaryRate(85);
        setBenefits(offerData?.benefits || '');
        setCustomTerms('');
        setContractPdfUrl(null);
        setUploadedPdfName(null);
      }
      setRecruiterAgreedCompliance(false);
      setViewingPolicyCode(null);
      setActiveTab(readOnly ? 'preview' : 'form');
    }
  }, [isOpen, existingContract, offerData, readOnly]);

  // Keep all hooks unconditionally before the early return so toggling `isOpen` preserves hook order.
  useEffect(() => {
    if (!isOpen || !token) return;
    const controller = new AbortController();
    void requestSmartCa<{ enabled: boolean }>(token, 'availability', { signal: controller.signal })
      .then((result) => setSmartCaEnabled(result.enabled))
      .catch(() => { if (!controller.signal.aborted) setSmartCaEnabled(false); });
    return () => controller.abort();
  }, [isOpen, token]);

  if (!isOpen) return null;

  // Live preview / view document — include signature fields so signed contracts show both parties
  const previewContract: ContractData = {
    id: existingContract?.id || 'preview-id',
    contractNumber: existingContract?.contractNumber || 'HDLD-DRAFT-XXXX',
    applicationId,
    status: existingContract?.status || 'DRAFT',
    contractType,
    signingMethod,
    jobTitle: existingContract?.jobTitle || jobTitle,
    salary: Number(salary) || 0,
    salaryPeriod: existingContract?.salaryPeriod || offerData?.salaryPeriod || 'MONTHLY',
    currency: existingContract?.currency || offerData?.currency || 'VND',
    startDate: startDate || new Date().toISOString(),
    endDate: contractType === 'INDEFINITE' ? null : endDate || null,
    workLocation,
    workingHours,
    probationPeriodMonths: probationMonths,
    probationSalaryRate,
    benefits,
    customTerms,
    contractPdfUrl: contractPdfUrl ?? null,
    signedPdfUrl: existingContract?.signedPdfUrl ?? null,
    candidateSignatureUrl: existingContract?.candidateSignatureUrl ?? null,
    candidateSignedAt: existingContract?.candidateSignedAt ?? null,
    employerSignatureUrl: existingContract?.employerSignatureUrl ?? null,
    employerSignedAt: existingContract?.employerSignedAt ?? null,
    pdfSha256Hash: existingContract?.pdfSha256Hash ?? null,
    auditCertificate: existingContract?.auditCertificate,
    version: existingContract?.version || 1,
    createdAt: existingContract?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    application: existingContract?.application || {
      id: applicationId,
      job: {
        id: 'preview-job-id',
        title: jobTitle,
        recruiter: {
          user: { fullName: offerData?.contactName || '[Đại diện tuyển dụng — sẽ lấy từ hồ sơ công ty khi gửi]' },
          company: { name: '[Tên công ty — sẽ lấy từ hồ sơ công ty khi gửi]', address: workLocation },
        },
      },
      candidate: {
        id: 'candidate-id',
        fullName: candidateName,
        email: offerData?.candidateEmail || '[Email ứng viên — lấy từ hồ sơ ứng tuyển]',
      },
    },
  };

  const documentContract: ContractData =
    readOnly && existingContract ? existingContract : previewContract;

  async function previewSmartCaPdf() {
    if (!existingContract?.id) return;
    const popup = window.open('', '_blank');
    if (!popup) {
      toast.error('Hãy cho phép trình duyệt mở cửa sổ xem PDF.');
      return;
    }
    popup.opener = null;
    try {
      const result = await requestSmartCa<{ url: string }>(token, `${existingContract.id}/pdf`);
      popup.location.replace(result.url);
    } catch (error) {
      popup.close();
      toast.error(error instanceof Error ? error.message : 'Không thể mở PDF.');
    }
  }

  const handleCustomPdfChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf') {
      toast.error('Chỉ chấp nhận định dạng tệp PDF (application/pdf).');
      e.target.value = '';
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error('Dung lượng file PDF không được vượt quá 15MB.');
      e.target.value = '';
      return;
    }

    setUploadingPdf(true);
    try {
      const res = signingMethod === 'SMARTCA'
        ? await uploadSmartCaPdf(token, file)
        : await uploadCustomContractTemplatePdf(token, file);
      setContractPdfUrl('reference' in res ? res.reference : res.url);
      setUploadedPdfName(res.fileName);
      toast.success('Đã tải lên file PDF hợp đồng tùy chỉnh thành công!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi khi tải lên file PDF hợp đồng');
    } finally {
      setUploadingPdf(false);
      e.target.value = '';
    }
  };

  const validateContractForm = (): boolean => {
    if (!salary || isNaN(Number(salary)) || Number(salary) <= 0) {
      toast.error('Vui lòng nhập mức lương hợp lệ.');
      return false;
    }
    if (!startDate) {
      toast.error('Vui lòng chọn ngày bắt đầu làm việc.');
      return false;
    }
    if (!Number.isInteger(probationMonths) || probationMonths < 0 || probationMonths > 6) {
      toast.error('Thời gian thử việc phải từ 0 đến 6 tháng theo Điều 25 Bộ luật Lao động 2019.');
      return false;
    }
    if (!Number.isInteger(probationSalaryRate) || probationSalaryRate < 85 || probationSalaryRate > 100) {
      toast.error('Mức hưởng lương thử việc phải từ 85% đến 100% theo Điều 26 Bộ luật Lao động 2019.');
      return false;
    }
    return true;
  };

  const handleSaveDraft = async () => {
    if (!validateContractForm()) return;

    setSubmitting(true);
    try {
      if (existingContract) {
        await updateContract(token, existingContract.id, {
          expectedVersion: existingContract.version,
          contractType,
          signingMethod,
          salary: Number(salary),
          startDate,
          endDate: contractType === 'INDEFINITE' ? undefined : endDate || undefined,
          workLocation,
          workingHours,
          probationPeriodMonths: probationMonths,
          probationSalaryRate,
          benefits,
          customTerms,
          contractPdfUrl: contractPdfUrl || '',
        });
        toast.success('Đã cập nhật bản nháp hợp đồng thành công!');
      } else {
        await createContract(token, {
          applicationId,
          contractType,
          signingMethod,
          salary: Number(salary),
          startDate,
          endDate: contractType === 'INDEFINITE' ? undefined : endDate || undefined,
          workLocation,
          workingHours,
          probationPeriodMonths: probationMonths,
          probationSalaryRate,
          benefits,
          customTerms,
          contractPdfUrl: contractPdfUrl || undefined,
        });
        toast.success('Đã tạo bản nháp hợp đồng thành công!');
      }
      await onSuccess();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Lỗi khi lưu hợp đồng');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendToCandidate = async () => {
    if (!validateContractForm()) return;
    if (!recruiterAgreedCompliance) {
      toast.error('Vui lòng tích chọn cam kết tuân thủ Bộ luật Lao động 2019 và Quy chuẩn tuyển dụng minh bạch.');
      return;
    }

    setSending(true);
    let saved: ContractData | undefined;
    try {
      if (!existingContract) {
        saved = await createContract(token, {
          applicationId,
          contractType,
          signingMethod,
          salary: Number(salary),
          startDate,
          endDate: contractType === 'INDEFINITE' ? undefined : endDate || undefined,
          workLocation,
          workingHours,
          probationPeriodMonths: probationMonths,
          probationSalaryRate,
          benefits,
          customTerms,
          contractPdfUrl: contractPdfUrl || undefined,
        });
      } else {
        saved = await updateContract(token, existingContract.id, {
          expectedVersion: existingContract.version,
          contractType,
          signingMethod,
          salary: Number(salary),
          startDate,
          endDate: contractType === 'INDEFINITE' ? undefined : endDate || undefined,
          workLocation,
          workingHours,
          probationPeriodMonths: probationMonths,
          probationSalaryRate,
          benefits,
          customTerms,
          contractPdfUrl: contractPdfUrl || '',
        });
      }

      await sendContract(token, saved.id, saved.version);
      toast.success('Đã gửi hợp đồng cho ứng viên xem xét thành công!');
      await onSuccess();
      onClose();
    } catch (err) {
      if (saved) await onSuccess();
      toast.error(err instanceof Error ? err.message : 'Không thể gửi hợp đồng');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label="Hợp đồng lao động" className="flex h-[92dvh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl font-sans overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <FileSignature className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {readOnly
                  ? 'Xem hợp đồng lao động'
                  : existingContract
                    ? 'Điều chỉnh hợp đồng lao động'
                    : 'Tạo hợp đồng lao động mới'}
              </h2>
              <p className="text-xs text-slate-500">
                Ứng viên: <strong className="text-slate-800">{candidateName}</strong> • Vị trí:{' '}
                <strong className="text-blue-700">{jobTitle}</strong>
                {readOnly && existingContract?.status === 'SIGNED' && (
                  <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-2xs font-bold text-emerald-800">
                    <CheckCircle2 className="size-3" /> Đã hoàn tất ký kết
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Tab switch — hidden in read-only view */}
            {!readOnly && (
              <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setActiveTab('form')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    activeTab === 'form'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <FileText className="size-3.5" /> Thiết lập điều khoản
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('preview')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    activeTab === 'preview'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Eye className="size-3.5" /> Xem trước văn bản
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>

        {/* Banner if candidate requested revision */}
        {!readOnly && existingContract?.status === 'REVISION_REQUESTED' && existingContract.latestRevisionNote && (
          <div className="border-b border-amber-200 bg-amber-50 px-6 py-3">
            <div className="flex items-start gap-2 text-xs text-amber-900">
              <AlertTriangle className="size-4 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <strong>Ứng viên gửi ý kiến yêu cầu điều chỉnh:</strong>
                <p className="mt-0.5 text-amber-800 italic">"{existingContract.latestRevisionNote}"</p>
              </div>
            </div>
          </div>
        )}

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-50/40">
          {readOnly || activeTab === 'preview' ? (
            <div className="py-2 space-y-4">
              {documentContract.contractPdfUrl && signingMethod !== 'SMARTCA' && (
                <div className="mx-auto max-w-4xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-[#EFF6FF] p-4 shadow-xs">
                  <div className="flex items-center gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white">
                      <FileText className="size-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[#1F2937]">
                          Mẫu Hợp đồng PDF tùy chỉnh của Doanh nghiệp
                        </span>
                        <span className="rounded-full bg-[#2563EB] px-2 py-0.5 text-2xs font-bold text-white">
                          Custom PDF
                        </span>
                      </div>
                      <p className="text-2xs text-slate-600 mt-0.5">
                        Hợp đồng này đính kèm văn bản PDF chính thức do HR tải lên.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void openAuthenticatedBackendFile(
                        documentContract.contractPdfUrl!,
                        token,
                        uploadedPdfName?.toLowerCase().endsWith('.pdf')
                          ? uploadedPdfName
                          : `${documentContract.contractNumber}.pdf`,
                      ).catch((err) =>
                        toast.error(
                          err instanceof Error ? err.message : 'Không thể mở PDF hợp đồng',
                        ),
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#3B82F6] transition shrink-0 cursor-pointer"
                  >
                    <ExternalLink className="size-3.5" />
                    Xem file PDF hợp đồng
                  </button>
                </div>
              )}
              {signingMethod === 'SMARTCA' && existingContract?.id && contractPdfUrl === existingContract.contractPdfUrl &&
                <button type="button" onClick={() => void previewSmartCaPdf()} className="text-sm font-semibold text-blue-700 underline">Xem PDF SmartCA đã lưu</button>}
              <ContractDocumentView contract={documentContract} token={token} showDownloadButton={signingMethod !== 'SMARTCA'} />
            </div>
          ) : activeTab === 'form' ? (
            <div className="mx-auto max-w-3xl space-y-6">
              {/* Card 1: Loại hợp đồng & Phương thức ký */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <FileText className="size-4 text-blue-600" />
                  Loại hợp đồng & Hình thức ký
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Loại hợp đồng lao động
                    </label>
                    <select
                      value={contractType}
                      onChange={(e) => setContractType(e.target.value as ContractType)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    >
                      <option value="FIXED_TERM">Hợp đồng xác định thời hạn (1 - 3 năm)</option>
                      <option value="PROBATION">Hợp đồng thử việc riêng</option>
                      <option value="INDEFINITE">Hợp đồng không xác định thời hạn</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Hình thức ký hợp đồng
                    </label>
                    <select
                      value={signingMethod}
                      onChange={(e) => {
                        const method = e.target.value as ContractSigningMethod;
                        if ((method === 'SMARTCA') !== (signingMethod === 'SMARTCA')) {
                          setContractPdfUrl(null);
                          setUploadedPdfName(null);
                        }
                        setSigningMethod(method);
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    >
                      <option value="MANUAL">Ký tay trên bản in (HR upload bản scan PDF)</option>
                      <option value="ELECTRONIC">Ký điện tử trực tiếp trên hệ thống (Gói Pro)</option>
                      {(smartCaEnabled || signingMethod === 'SMARTCA') && <option value="SMARTCA">Ký số VNPT SmartCA</option>}
                    </select>
                  </div>
                </div>

                {/* Custom Contract PDF Upload Section */}
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-[#1F2937]">
                      {signingMethod === 'SMARTCA' ? 'Tải PDF sẽ dùng để ký số (bắt buộc)' : 'Tải PDF hợp đồng riêng (tùy chọn)'}
                    </label>
                    <span className="text-2xs text-slate-500">
                      {signingMethod === 'SMARTCA' ? 'PDF tối đa 15 MB' : 'PDF tối đa 15 MB · Có thể dùng mẫu hệ thống'}
                    </span>
                  </div>

                  {contractPdfUrl ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-blue-200 bg-[#EFF6FF] p-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white">
                          <FileText className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-[#1F2937] truncate">
                              {uploadedPdfName || 'File PDF hợp đồng tùy chỉnh'}
                            </span>
                            <span className="rounded-full bg-[#2563EB] px-2 py-0.5 text-2xs font-bold text-white shrink-0">
                              Đã tải lên
                            </span>
                          </div>
                          <p className="text-2xs text-slate-600">
                            Ứng viên sẽ xem được file PDF này cùng với bảng tóm tắt điều khoản hợp đồng.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {signingMethod !== 'SMARTCA' && (
                          <button
                            type="button"
                            onClick={() => {
                              void openAuthenticatedBackendFile(
                                contractPdfUrl,
                                token,
                                uploadedPdfName?.toLowerCase().endsWith('.pdf')
                                  ? uploadedPdfName
                                  : 'contract-template.pdf',
                              ).catch((err) =>
                                toast.error(
                                  err instanceof Error ? err.message : 'Không thể mở PDF hợp đồng',
                                ),
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-bold text-[#2563EB] hover:bg-blue-50 transition cursor-pointer"
                          >
                            <ExternalLink className="size-3.5" />
                            Xem PDF
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setContractPdfUrl(null);
                            setUploadedPdfName(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                        >
                          <Trash2 className="size-3.5" />
                          Dùng mẫu hệ thống
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-blue-300 bg-[#EFF6FF]/60 px-4 py-3 cursor-pointer hover:bg-[#EFF6FF] transition">
                      <div className="flex items-center gap-2.5">
                        {uploadingPdf ? (
                          <Loader2 className="size-4 text-[#2563EB] animate-spin shrink-0" />
                        ) : (
                          <Upload className="size-4 text-[#2563EB] shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-[#1F2937]">
                          {uploadingPdf
                            ? 'Đang tải lên file PDF hợp đồng...'
                            : 'Chọn file PDF hợp đồng theo mẫu riêng của doanh nghiệp (hoặc bỏ qua để dùng mẫu chuẩn)'}
                        </span>
                      </div>
                      <span className="rounded-lg bg-[#2563EB] px-3 py-1 text-2xs font-bold text-white hover:bg-[#3B82F6] shrink-0">
                        Chọn file PDF
                      </span>
                      <input
                        type="file"
                        accept="application/pdf"
                        onChange={handleCustomPdfChange}
                        disabled={uploadingPdf}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Card 2: Lương & Thời gian làm việc */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <DollarSign className="size-4 text-emerald-600" />
                  Mức lương & Thời gian hiệu lực
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Mức lương chính thức (VND/tháng) *
                    </label>
                    <input
                      type="number"
                      value={salary}
                      onChange={(e) => setSalary(e.target.value)}
                      placeholder="VD: 25000000"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-blue-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Ngày bắt đầu làm việc *
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>

                  {contractType !== 'INDEFINITE' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Ngày kết thúc hợp đồng
                      </label>
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                  )}
                </div>

                {/* Chế độ thử việc */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Thời gian thử việc (tháng)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={6}
                      value={probationMonths}
                      onChange={(e) => setProbationMonths(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Hưởng lương thử việc (%, tối thiểu 85%)
                    </label>
                    <input
                      type="number"
                      min={85}
                      max={100}
                      value={probationSalaryRate}
                      onChange={(e) => setProbationSalaryRate(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                </div>
              </div>

              {/* Card 3: Địa điểm & Thời giờ & Phúc lợi */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Building2 className="size-4 text-purple-600" />
                  Địa điểm & Chế độ làm việc
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Địa điểm làm việc
                    </label>
                    <input
                      type="text"
                      value={workLocation}
                      onChange={(e) => setWorkLocation(e.target.value)}
                      placeholder="VD: Tòa nhà FPT, Cầu Giấy, Hà Nội"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Thời giờ làm việc tiêu chuẩn
                    </label>
                    <input
                      type="text"
                      value={workingHours}
                      onChange={(e) => setWorkingHours(e.target.value)}
                      placeholder="VD: Thứ 2 - Thứ 6 (8h30 - 17h30)"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Phúc lợi, thưởng & phụ cấp
                  </label>
                  <textarea
                    rows={2}
                    value={benefits}
                    onChange={(e) => setBenefits(e.target.value)}
                    placeholder="VD: Thưởng lương tháng 13, Bảo hiểm PVI, Hỗ trợ cơm trưa..."
                    className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Điều khoản bổ sung đặc biệt (Tùy chọn)
                  </label>
                  <textarea
                    rows={2}
                    value={customTerms}
                    onChange={(e) => setCustomTerms(e.target.value)}
                    placeholder="VD: Điều khoản bảo mật NDA, cam kết không cạnh tranh sau thôi việc..."
                    className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-medium text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 resize-none"
                  />
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Modal Footer Actions */}
        <div className="border-t border-slate-100 bg-white px-6 py-4 space-y-3">
          {readOnly ? (
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Đóng
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3">
                <label className="flex items-start gap-2.5 cursor-pointer group">
                  <input
                    type="checkbox"
                    checked={recruiterAgreedCompliance}
                    onChange={(e) => setRecruiterAgreedCompliance(e.target.checked)}
                    className="mt-0.5 size-4 rounded border-slate-300 text-[#2563EB] focus:ring-blue-500 cursor-pointer"
                  />
                  <span className="text-xs text-slate-700 leading-snug group-hover:text-slate-900 select-none">
                    Đại diện Doanh nghiệp cam kết <strong>nội dung hợp đồng tuân thủ Bộ luật Lao động 2019</strong> và không thu phí trái phép của ứng viên theo{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setViewingPolicyCode('RECRUITER_CODE_OF_CONDUCT');
                      }}
                      className="font-bold text-[#2563EB] underline hover:text-blue-800 cursor-pointer"
                    >
                      Quy chuẩn Tuyển dụng Minh bạch
                    </button>.
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Đóng
                </button>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    disabled={submitting || sending}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                    Lưu bản nháp
                  </button>

                  <button
                    type="button"
                    onClick={handleSendToCandidate}
                    disabled={submitting || sending || !recruiterAgreedCompliance}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                  >
                    {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                    Gửi ứng viên duyệt
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Policy Quick View Modal */}
      <PolicyQuickViewModal
        isOpen={Boolean(viewingPolicyCode)}
        onClose={() => setViewingPolicyCode(null)}
        policyCode={viewingPolicyCode}
      />
    </div>
  );
}
