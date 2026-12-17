'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  FileCheck,
  FileText,
  ShieldCheck,
  ShieldAlert,
  Download,
  ExternalLink,
  Copy,
  Check,
  Search,
  Building2,
  Calendar,
  DollarSign,
  Clock,
  ArrowUpDown,
  PenTool,
  AlertCircle,
  Sparkles,
  Briefcase,
  CheckCircle2,
  HelpCircle,
  X,
  FileSignature,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  type ContractData,
  downloadSignedContractPdf,
} from '@/lib/contract-api';
import { CandidateContractReviewModal } from './CandidateContractReviewModal';
import { CandidateWarrantyFeedbackModal } from './CandidateWarrantyFeedbackModal';
import { ReportDisputeModal } from '@/components/common/disputes/ReportDisputeModal';

interface CandidateContractsPortalProps {
  initialContracts: ContractData[];
  candidateName: string;
  token: string;
}

export type ContractFilterTab =
  | 'ALL'
  | 'ACTIVE'
  | 'PENDING_CANDIDATE'
  | 'PENDING_EMPLOYER'
  | 'CLOSED';

export type ContractSortOption = 'NEWEST' | 'EXPIRING_SOON';

interface ComputedStatus {
  label: string;
  badgeClass: string;
  category: 'ACTIVE' | 'PENDING_CANDIDATE' | 'PENDING_EMPLOYER' | 'CLOSED';
}

function computeContractStatus(contract: ContractData): ComputedStatus {
  const now = new Date();
  const startDate = contract.startDate ? new Date(contract.startDate) : null;
  const endDate = contract.endDate ? new Date(contract.endDate) : null;

  if (contract.status === 'PENDING_REVIEW') {
    return {
      label: 'Chờ bạn xem xét',
      badgeClass: 'border-amber-300 bg-amber-50 text-amber-800',
      category: 'PENDING_CANDIDATE',
    };
  }

  if (contract.status === 'REVISION_REQUESTED') {
    return {
      label: 'Đang yêu cầu sửa điều khoản',
      badgeClass: 'border-orange-300 bg-orange-50 text-orange-800',
      category: 'PENDING_EMPLOYER',
    };
  }

  if (contract.status === 'APPROVED') {
    if (contract.signingMethod === 'SMARTCA') {
      if (!contract.employerSignedAt) {
        return {
          label: 'Chờ doanh nghiệp ký trước',
          badgeClass: 'border-purple-300 bg-purple-50 text-purple-800',
          category: 'PENDING_EMPLOYER',
        };
      }
      if (!contract.candidateSignedAt) {
        return {
          label: 'Chờ bạn ký đối ứng (SmartCA)',
          badgeClass: 'border-blue-300 bg-[#EFF6FF] text-[#2563EB] font-bold',
          category: 'PENDING_CANDIDATE',
        };
      }
    } else {
      // OTP flow
      if (!contract.candidateSignedAt) {
        return {
          label: 'Chờ bạn ký số (OTP)',
          badgeClass: 'border-blue-300 bg-[#EFF6FF] text-[#2563EB] font-bold',
          category: 'PENDING_CANDIDATE',
        };
      }
      if (!contract.employerSignedAt) {
        return {
          label: 'Chờ đối tác đối ký',
          badgeClass: 'border-indigo-300 bg-indigo-50 text-indigo-800',
          category: 'PENDING_EMPLOYER',
        };
      }
    }
  }

  if (contract.status === 'SIGNED') {
    if (startDate && now < startDate) {
      return {
        label: 'Đã ký - Chờ bắt đầu việc',
        badgeClass: 'border-cyan-300 bg-cyan-50 text-cyan-800',
        category: 'ACTIVE',
      };
    }
    if (endDate && now > endDate) {
      return {
        label: 'Đã hoàn tất thời hạn',
        badgeClass: 'border-slate-300 bg-slate-100 text-slate-700',
        category: 'CLOSED',
      };
    }
    return {
      label: 'Đang có hiệu lực',
      badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800 font-bold',
      category: 'ACTIVE',
    };
  }

  if (contract.status === 'CANCELLED' || contract.status === 'REJECTED') {
    if (contract.isWarrantyClaimed) {
      return {
        label: 'Đã chấm dứt (Có yêu cầu bảo hành)',
        badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
        category: 'CLOSED',
      };
    }
    return {
      label: 'Đã hủy bỏ',
      badgeClass: 'border-slate-300 bg-slate-100 text-slate-600',
      category: 'CLOSED',
    };
  }

  return {
    label: contract.status,
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-700',
    category: 'CLOSED',
  };
}

export function CandidateContractsPortal({
  initialContracts,
  candidateName,
  token,
}: CandidateContractsPortalProps) {
  const router = useRouter();
  const [contracts, setContracts] = useState<ContractData[]>(initialContracts);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<ContractFilterTab>('ALL');
  const [sortBy, setSortBy] = useState<ContractSortOption>('NEWEST');
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  // Modals state
  const [selectedReviewContract, setSelectedReviewContract] = useState<ContractData | null>(null);
  const [selectedWarrantyContract, setSelectedWarrantyContract] = useState<ContractData | null>(
    null,
  );
  const [selectedDisputeContract, setSelectedDisputeContract] = useState<ContractData | null>(null);

  const handleCopyHash = (hash: string) => {
    navigator.clipboard.writeText(hash);
    setCopiedHash(hash);
    toast.success('Đã sao chép mã niêm phong SHA-256 vào clipboard.');
    setTimeout(() => setCopiedHash(null), 2500);
  };

  // Gợi ý hành động theo đúng hình thức ký của các hợp đồng đang chờ bạn
  const pendingHint = useMemo(() => {
    const pending = contracts.filter((c) => computeContractStatus(c).category === 'PENDING_CANDIDATE');
    if (pending.length === 0) return 'Không có hợp đồng cần xử lý';
    const parts: string[] = [];
    if (pending.some((c) => c.status === 'PENDING_REVIEW')) parts.push('xem xét điều khoản');
    if (pending.some((c) => c.status === 'APPROVED' && c.signingMethod === 'ELECTRONIC')) parts.push('ký OTP');
    if (pending.some((c) => c.status === 'APPROVED' && c.signingMethod === 'SMARTCA')) parts.push('ký SmartCA');
    if (pending.some((c) => c.status === 'APPROVED' && c.signingMethod === 'MANUAL')) parts.push('ký tay ngoài ứng dụng');
    return `Cần ${parts.join(' / ')}`;
  }, [contracts]);

  // KPI Metrics
  const metrics = useMemo(() => {
    let active = 0;
    let pendingCandidate = 0;
    let pendingEmployer = 0;
    let warrantyCount = 0;

    contracts.forEach((c) => {
      const computed = computeContractStatus(c);
      if (computed.category === 'ACTIVE') active++;
      else if (computed.category === 'PENDING_CANDIDATE') pendingCandidate++;
      else if (computed.category === 'PENDING_EMPLOYER') pendingEmployer++;

      if (c.isWarrantyClaimed) warrantyCount++;
    });

    return { active, pendingCandidate, pendingEmployer, warrantyCount };
  }, [contracts]);

  // Filtered & Sorted contracts
  const filteredContracts = useMemo(() => {
    let list = contracts;

    // Filter by tab
    if (activeTab === 'ACTIVE') {
      list = list.filter((c) => computeContractStatus(c).category === 'ACTIVE');
    } else if (activeTab === 'PENDING_CANDIDATE') {
      list = list.filter((c) => computeContractStatus(c).category === 'PENDING_CANDIDATE');
    } else if (activeTab === 'PENDING_EMPLOYER') {
      list = list.filter((c) => computeContractStatus(c).category === 'PENDING_EMPLOYER');
    } else if (activeTab === 'CLOSED') {
      list = list.filter((c) => computeContractStatus(c).category === 'CLOSED');
    }

    // Filter by search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (c) =>
          c.contractNumber.toLowerCase().includes(q) ||
          (c.jobTitle && c.jobTitle.toLowerCase().includes(q)) ||
          c.application?.job?.title.toLowerCase().includes(q) ||
          c.application?.job?.recruiter?.company?.name?.toLowerCase().includes(q),
      );
    }

    // Sort
    return [...list].sort((a, b) => {
      if (sortBy === 'EXPIRING_SOON') {
        const timeA = a.endDate ? new Date(a.endDate).getTime() : Infinity;
        const timeB = b.endDate ? new Date(b.endDate).getTime() : Infinity;
        return timeA - timeB;
      }
      // NEWEST createdAt
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [contracts, activeTab, searchQuery, sortBy]);

  return (
    <div className="space-y-8">
      {/* 1. Header & Legal Compliance Strip */}
      <section className="overflow-hidden rounded-2xl border border-[#BFDBFE]/80 bg-gradient-to-br from-[#EFF6FF] via-white to-white p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-white/90 px-3 py-1 text-xs font-bold text-[#2563EB]">
              <ShieldCheck className="size-3.5" strokeWidth={2} />
              Bộ Luật Lao Động 2019 & Luật Giao Dịch Điện Tử 2023
            </div>
            <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#1F2937] sm:text-3xl">
              Quản lý Hợp đồng lao động & Chữ ký số
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">
              Toàn văn hợp đồng lao động điện tử, biên bản niêm phong kiểm toán mật mã SHA-256 và cơ chế đối chất bảo hành tuyển dụng.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="border-slate-200 text-slate-700 font-semibold hover:border-[#2563EB] hover:text-[#2563EB]"
            >
              <Link href="/verify-contract" target="_blank">
                <Search className="mr-1.5 size-4" />
                Tra cứu công khai
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold"
            >
              <Link href="/candidate/applications">
                <Briefcase className="mr-1.5 size-4" />
                Đơn ứng tuyển của tôi
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* 2. Top KPI Summary Cards */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {/* Metric 1: Đang hiệu lực */}
        <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/50 p-4 shadow-2xs transition-all hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-800">
              Đang hiệu lực
            </span>
            <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="size-4" />
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-extrabold text-emerald-950">{metrics.active}</span>
            <p className="mt-0.5 text-xs text-emerald-700">Hợp đồng lao động chính thức</p>
          </div>
        </div>

        {/* Metric 2: Chờ bạn xử lý (xem xét hoặc ký, tùy hình thức ký của từng hợp đồng) */}
        <div className="rounded-2xl border border-blue-200/90 bg-blue-50/50 p-4 shadow-2xs transition-all hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-blue-800">
              Chờ bạn xử lý
            </span>
            <span className="flex size-7 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
              <PenTool className="size-4" />
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-extrabold text-blue-950">
              {metrics.pendingCandidate}
            </span>
            <p className="mt-0.5 text-xs text-blue-700">
              {pendingHint}
            </p>
          </div>
        </div>

        {/* Metric 3: Chờ đối tác ký */}
        <div className="rounded-2xl border border-purple-200/90 bg-purple-50/50 p-4 shadow-2xs transition-all hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-purple-800">
              Chờ đối tác đối ký
            </span>
            <span className="flex size-7 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
              <Clock className="size-4" />
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-extrabold text-purple-950">
              {metrics.pendingEmployer}
            </span>
            <p className="mt-0.5 text-xs text-purple-700">Chờ nhà tuyển dụng hoàn tất</p>
          </div>
        </div>

        {/* Metric 4: Bảo hành việc làm */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs transition-all hover:shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Bảo hành việc làm
            </span>
            <span className="flex size-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <ShieldAlert className="size-4" />
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-extrabold text-slate-900">
              {metrics.warrantyCount > 0 ? `${metrics.warrantyCount} sự vụ` : 'An toàn'}
            </span>
            <p className="mt-0.5 text-xs text-slate-500">
              {metrics.warrantyCount > 0
                ? 'Đang có tranh chấp bảo hành'
                : 'Bảo vệ quyền lợi 30 ngày'}
            </p>
          </div>
        </div>
      </section>

      {/* 3. Filter & Search Controls */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        {/* Search Input */}
        <div className="relative min-w-[14rem] flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
          <input
            type="text"
            placeholder="Số hợp đồng, chức danh, công ty"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-9 pl-9 pr-8 text-xs bg-white rounded-xl border border-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-slate-100 text-slate-400"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {/* Tabs & Sort Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Status Filter Tabs */}
          <div className="flex items-center gap-1 rounded-xl bg-slate-100/80 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('ALL')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'ALL'
                  ? 'bg-white text-[#2563EB] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tất cả ({contracts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ACTIVE')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'ACTIVE'
                  ? 'bg-white text-[#2563EB] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Hiệu lực ({metrics.active})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('PENDING_CANDIDATE')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'PENDING_CANDIDATE'
                  ? 'bg-white text-[#2563EB] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Chờ bạn ký ({metrics.pendingCandidate})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('PENDING_EMPLOYER')}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'PENDING_EMPLOYER'
                  ? 'bg-white text-[#2563EB] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Chờ đối tác ({metrics.pendingEmployer})
            </button>
          </div>

          {/* Sort Dropdown */}
          <div className="flex items-center gap-1 text-xs text-slate-500 pl-2">
            <ArrowUpDown className="size-3.5 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ContractSortOption)}
              className="bg-transparent font-semibold text-slate-700 hover:text-[#2563EB] cursor-pointer focus:outline-none"
            >
              <option value="NEWEST">Tạo mới nhất</option>
              <option value="EXPIRING_SOON">Hạn hiệu lực gần nhất</option>
            </select>
          </div>
        </div>
      </section>

      {/* 4. Contracts Repository Cards List */}
      <section className="space-y-4">
        {filteredContracts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center shadow-xs">
            <FileText className="size-10 mx-auto text-slate-300 stroke-[1.5]" />
            <h3 className="mt-3 text-base font-bold text-[#1F2937]">Không tìm thấy hợp đồng nào</h3>
            <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
              {searchQuery
                ? 'Không có kết quả khớp với từ khóa tìm kiếm. Vui lòng thử lại.'
                : 'Bạn chưa có hợp đồng lao động nào được khởi tạo hoặc ký kết.'}
            </p>
            <Button asChild className="mt-4 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs">
              <Link href="/candidate/applications">Kiểm tra đơn ứng tuyển</Link>
            </Button>
          </div>
        ) : (
          filteredContracts.map((contract) => {
            const computedStatus = computeContractStatus(contract);
            const companyName =
              contract.application?.job?.recruiter?.company?.name ?? 'Doanh nghiệp tuyển dụng';
            const jobTitle = contract.jobTitle || contract.application?.job?.title || 'Vị trí công việc';
            const isSigned = contract.status === 'SIGNED';

            return (
              <article
                key={contract.id}
                className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-xs transition-all hover:border-blue-200 hover:shadow-sm"
              >
                {/* Top Row: Company & Contract Number & Status Badge */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#2563EB] bg-[#EFF6FF] px-2.5 py-0.5 rounded-md border border-[#BFDBFE]">
                        {contract.contractNumber}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${computedStatus.badgeClass}`}
                      >
                        {computedStatus.label}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {contract.contractType === 'PROBATION'
                          ? 'Hợp đồng thử việc'
                          : contract.contractType === 'FIXED_TERM'
                            ? 'Có thời hạn'
                            : contract.contractType === 'INDEFINITE'
                              ? 'Không xác định thời hạn'
                              : 'Hợp đồng thực tập'}
                      </span>
                    </div>

                    {/* Job Title & Company */}
                    <h2 className="mt-2.5 text-lg font-extrabold text-[#1F2937] tracking-tight">
                      {jobTitle}
                    </h2>

                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                        <Building2 className="size-3.5 text-[#2563EB]" />
                        {companyName}
                      </span>
                      {contract.workLocation && (
                        <span className="text-slate-500">
                          Địa điểm: <strong className="text-slate-700">{contract.workLocation}</strong>
                        </span>
                      )}
                      {contract.salary && (
                        <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
                          <DollarSign className="size-3.5 text-emerald-600" />
                          {Number(contract.salary).toLocaleString('vi-VN')} {contract.currency || 'VND'}
                          {contract.salaryPeriod === 'MONTHLY' ? '/tháng' : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Primary CTA Buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      onClick={() => setSelectedReviewContract(contract)}
                      className={`text-xs font-semibold ${
                        computedStatus.category === 'PENDING_CANDIDATE'
                          ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-xs'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <FileSignature className="size-3.5 mr-1.5" />
                      {computedStatus.category === 'PENDING_CANDIDATE'
                        ? 'Xem & Ký hợp đồng'
                        : 'Xem văn bản hợp đồng'}
                    </Button>

                    {isSigned && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="border-slate-200 text-slate-700 hover:bg-[#EFF6FF] hover:text-[#2563EB] text-xs font-semibold"
                        onClick={async () => {
                          try {
                            await downloadSignedContractPdf(
                              token,
                              contract.id,
                              `${contract.contractNumber ?? contract.id}.pdf`,
                            );
                            toast.success('Đã tải PDF hợp đồng.');
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : 'Không tải được PDF có chữ ký.',
                            );
                          }
                        }}
                      >
                        <Download className="size-3.5 mr-1.5" />
                        Tải PDF có chữ ký
                      </Button>
                    )}
                  </div>
                </div>

                {/* Middle Row: Duration & Details Grid */}
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3 text-xs">
                  <div>
                    <span className="text-slate-400 font-medium">Thời hạn hợp đồng:</span>
                    <p className="mt-0.5 font-bold text-slate-800">
                      {contract.startDate
                        ? new Date(contract.startDate).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
                        : '—'}
                      {' đến '}
                      {contract.endDate
                        ? new Date(contract.endDate).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
                        : 'Không xác định'}
                    </p>
                  </div>

                  <div>
                    <span className="text-slate-400 font-medium">Phương thức ký số:</span>
                    <p className="mt-0.5 font-bold text-slate-800">
                      {contract.signingMethod === 'SMARTCA'
                        ? 'VNPT SmartCA (Chữ ký số từ xa)'
                        : contract.signingMethod === 'MANUAL'
                          ? 'Bản scan ký tay đối soát'
                          : 'Ký điện tử OTP (DocuSign)'}
                    </p>
                  </div>

                  <div>
                    <span className="text-slate-400 font-medium">Tiến độ chữ ký:</span>
                    <p className="mt-0.5 font-bold text-slate-800">
                      {contract.candidateSignedAt && contract.employerSignedAt
                        ? 'Đã hoàn tất chữ ký 2 bên'
                        : contract.candidateSignedAt
                          ? 'Ứng viên đã ký (chờ NTD)'
                          : contract.employerSignedAt
                            ? 'NTD đã ký (chờ ứng viên)'
                            : 'Chưa bên nào thực hiện ký'}
                    </p>
                  </div>
                </div>

                {/* Cryptographic Seal & Verification Strip */}
                {contract.pdfSha256Hash && (
                  <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-100 bg-[#EFF6FF]/60 px-3.5 py-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <ShieldCheck className="size-4 text-[#2563EB] shrink-0" />
                      <span className="font-semibold text-slate-700 shrink-0">Niêm phong SHA-256:</span>
                      <code className="font-mono text-[11px] text-slate-600 truncate max-w-xs sm:max-w-md">
                        {contract.pdfSha256Hash}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyHash(contract.pdfSha256Hash!)}
                        className="p-1 rounded-md text-slate-400 hover:text-[#2563EB] hover:bg-white transition-colors"
                        title="Sao chép SHA-256 hash"
                      >
                        {copiedHash === contract.pdfSha256Hash ? (
                          <Check className="size-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                      </button>
                    </div>

                    <Link
                      href={`/verify-contract?number=${encodeURIComponent(contract.contractNumber)}`}
                      target="_blank"
                      className="inline-flex items-center gap-1 font-semibold text-[#2563EB] hover:underline text-xs"
                    >
                      Đối soát công khai
                      <ExternalLink className="size-3" />
                    </Link>
                  </div>
                )}

                {/* Post-signing Warranty Protection Banner */}
                {contract.isWarrantyClaimed && (
                  <div className="mt-3.5 flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900">
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="size-4 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Đang có yêu cầu bảo hành từ phía nhà tuyển dụng</p>
                        <p className="mt-0.5 text-amber-800">
                          Nhà tuyển dụng đã gửi yêu cầu bảo hành việc làm. Bạn có quyền gửi ý kiến đối chất phản biện để hội đồng trọng tài SmartRecruit xem xét.
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => setSelectedWarrantyContract(contract)}
                      className="bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs shrink-0"
                    >
                      Đối chất bảo hành
                    </Button>
                  </div>
                )}

                {/* Footer Action Links */}
                <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between text-xs text-slate-500">
                  <div className="flex items-center gap-3">
                    {contract.candidateSignedAt && (
                      <span>
                        Ứng viên ký: {new Date(contract.candidateSignedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                      </span>
                    )}
                    {contract.employerSignedAt && (
                      <span>
                        • NTD ký: {new Date(contract.employerSignedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setSelectedDisputeContract(contract)}
                      className="text-slate-500 hover:text-rose-600 font-semibold transition-colors"
                    >
                      Báo cáo tranh chấp / Vi phạm
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* 5. Modals Integration */}

      {/* Modal 1: Contract Review / E-Sign Modal */}
      {selectedReviewContract && (
        <CandidateContractReviewModal
          isOpen={!!selectedReviewContract}
          onClose={() => setSelectedReviewContract(null)}
          token={token}
          contract={selectedReviewContract}
          candidateName={candidateName}
          onSuccess={() => {
            setSelectedReviewContract(null);
            router.refresh();
          }}
        />
      )}

      {/* Modal 2: Warranty Feedback Modal */}
      {selectedWarrantyContract && (
        <CandidateWarrantyFeedbackModal
          isOpen={!!selectedWarrantyContract}
          onClose={() => setSelectedWarrantyContract(null)}
          token={token}
          contractId={selectedWarrantyContract.id}
          contractNumber={selectedWarrantyContract.contractNumber}
          jobTitle={
            selectedWarrantyContract.jobTitle ||
            selectedWarrantyContract.application?.job?.title ||
            'Vị trí việc làm'
          }
          existingClaim={selectedWarrantyContract.warrantyClaim}
          onSuccess={() => {
            setSelectedWarrantyContract(null);
            router.refresh();
          }}
        />
      )}

      {/* Modal 3: Report Dispute Modal */}
      {selectedDisputeContract && (
        <ReportDisputeModal
          isOpen={!!selectedDisputeContract}
          onClose={() => setSelectedDisputeContract(null)}
          token={token}
          contractId={selectedDisputeContract.id}
          applicationId={
            selectedDisputeContract.applicationId ||
            selectedDisputeContract.application?.id ||
            ''
          }
          companyName={
            selectedDisputeContract.application?.job?.recruiter?.company?.name ?? 'Nhà tuyển dụng'
          }
          jobTitle={
            selectedDisputeContract.jobTitle ||
            selectedDisputeContract.application?.job?.title ||
            'Vị trí việc làm'
          }
          currentUserRole="CANDIDATE"
          candidateName={candidateName}
          onSubmitted={() => {
            setSelectedDisputeContract(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
