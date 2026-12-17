export type ContractStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'REVISION_REQUESTED'
  | 'APPROVED'
  | 'SIGNED'
  | 'REJECTED'
  | 'CANCELLED';

export type ContractType = 'PROBATION' | 'FIXED_TERM' | 'INDEFINITE' | 'INTERNSHIP';
export type ContractSigningMethod = 'MANUAL' | 'ELECTRONIC' | 'SMARTCA';

export interface ContractHistoryItem {
  id: string;
  contractId: string;
  action: string;
  performedByUserId?: string | null;
  note?: string | null;
  snapshot?: any;
  createdAt: string;
}

export interface ContractData {
  id: string;
  contractNumber: string;
  publicLookupCode?: string;
  applicationId: string;
  offerId?: string | null;
  status: ContractStatus;
  contractType: ContractType;
  signingMethod: ContractSigningMethod;
  jobTitle: string;
  salary: number | string;
  salaryPeriod: string;
  currency: string;
  startDate: string;
  endDate?: string | null;
  workType?: string | null;
  workLocation?: string | null;
  workingHours?: string | null;
  probationPeriodMonths?: number | null;
  probationSalaryRate?: number | null;
  benefits?: string | null;
  customTerms?: string | null;
  contractPdfUrl?: string | null;
  signedPdfUrl?: string | null;
  candidateSignatureUrl?: string | null;
  candidateSignedAt?: string | null;
  employerSignatureUrl?: string | null;
  employerSignedAt?: string | null;
  pdfSha256Hash?: string | null;
  candidateSignerIp?: string | null;
  candidateOtpVerifiedAt?: string | null;
  employerSignerIp?: string | null;
  employerOtpVerifiedAt?: string | null;
  auditCertificate?: any;
  latestRevisionNote?: string | null;
  version: number;
  documentRevisionId?: string;
  documentVersion?: number;
  createdAt: string;
  updatedAt: string;
  application?: {
    id: string;
    job?: {
      id: string;
      title: string;
      recruiter?: {
        userId?: string;
        user?: { fullName?: string; email?: string };
        company?: { id?: string; name?: string; logoUrl?: string; address?: string };
      };
    };
    candidate?: {
      id: string;
      fullName: string;
      email: string;
      phone?: string | null;
      address?: string | null;
      userId?: string;
    };
  };
  offer?: any;
  isWarrantyClaimed?: boolean;
  warrantyClaim?: any;
  histories?: ContractHistoryItem[];
  allowedActions?: { edit: boolean; review: boolean; signOtp: boolean; submitScan: boolean };
  scanReview?: { status: 'SCAN_PENDING_REVIEW' | 'SCAN_APPROVED' | 'SCAN_REJECTED'; note?: string | null } | null;
}

export interface CreateContractInput {
  applicationId: string;
  offerId?: string;
  contractType?: ContractType;
  signingMethod?: ContractSigningMethod;
  jobTitle?: string;
  salary?: number;
  salaryPeriod?: string;
  currency?: string;
  startDate?: string;
  endDate?: string;
  workType?: string;
  workLocation?: string;
  workingHours?: string;
  probationPeriodMonths?: number;
  probationSalaryRate?: number;
  benefits?: string;
  customTerms?: string;
  contractPdfUrl?: string | null;
}

export type CreateContractPayload = CreateContractInput;

export interface UpdateContractInput {
  expectedVersion: number;
  contractType?: ContractType;
  signingMethod?: ContractSigningMethod;
  jobTitle?: string;
  salary?: number;
  salaryPeriod?: string;
  currency?: string;
  startDate?: string;
  endDate?: string;
  workType?: string;
  workLocation?: string;
  workingHours?: string;
  probationPeriodMonths?: number;
  probationSalaryRate?: number;
  benefits?: string;
  customTerms?: string;
  contractPdfUrl?: string | null;
}

export type UpdateContractPayload = UpdateContractInput;

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export class ContractApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function handleResponse<T>(res: Response): Promise<T> {
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = Array.isArray(json.message)
      ? json.message.join(', ')
      : json.message || `Lỗi yêu cầu: ${res.status}`;
    throw new ContractApiError(message, res.status);
  }
  return json as T;
}

export interface UploadedContractTemplatePdf {
  url: string;
  fileName: string;
  size: number;
  sha256Hash: string;
}

export async function uploadCustomContractTemplatePdf(
  token: string,
  file: File,
): Promise<UploadedContractTemplatePdf> {
  const formData = new FormData();
  formData.append('file', file);

  const res = await fetch(`${API_BASE}/contracts/upload-template-pdf`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });
  return handleResponse<UploadedContractTemplatePdf>(res);
}

export async function createContract(
  token: string,
  input: CreateContractInput,
): Promise<ContractData> {
  const res = await fetch(`${API_BASE}/contracts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  return handleResponse<ContractData>(res);
}

export async function getContractByApplication(
  token: string,
  applicationId: string,
): Promise<{ contract: ContractData | null; isRecruiter?: boolean; isCandidate?: boolean }> {
  const res = await fetch(`${API_BASE}/contracts/application/${applicationId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  return handleResponse<{ contract: ContractData | null; isRecruiter?: boolean; isCandidate?: boolean }>(res);
}

export function getContractDownloadUrl(contractId: string): string {
  return `${API_BASE}/contracts/${contractId}/download-signed`;
}

/**
 * Tải PDF có chữ ký. Endpoint yêu cầu Bearer nên không thể dùng thẻ <a href>;
 * fetch kèm header rồi kích hoạt tải qua object URL (không đưa token vào URL).
 */
export async function downloadSignedContractPdf(
  token: string,
  contractId: string,
  fileName = `hop-dong-${contractId}.pdf`,
): Promise<void> {
  const res = await fetch(getContractDownloadUrl(contractId), {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) return handleResponse<never>(res);
  const blob = await res.blob();
  // 200 nhưng không phải PDF (HTML/JSON lỗi, rỗng) thì báo lỗi rõ thay vì "tải" file hỏng.
  if (blob.size === 0 || !/pdf|octet-stream/i.test(blob.type || res.headers.get('content-type') || '')) {
    throw new Error('Máy chủ không trả về tệp PDF hợp lệ. Vui lòng thử lại hoặc dùng liên kết PDF dùng để ký.');
  }
  const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
  const objectUrl = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

export async function getMyContracts(token: string): Promise<ContractData[]> {
  const res = await fetch(`${API_BASE}/contracts/my`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    return [];
  }
  return res.json();
}

export async function getContractById(
  token: string,
  contractId: string,
): Promise<{ contract: ContractData; isRecruiter?: boolean; isCandidate?: boolean }> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  return handleResponse<{ contract: ContractData; isRecruiter?: boolean; isCandidate?: boolean }>(res);
}

export async function updateContract(
  token: string,
  contractId: string,
  input: UpdateContractInput,
): Promise<ContractData> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  return handleResponse<ContractData>(res);
}

export async function sendContract(
  token: string,
  contractId: string,
  expectedVersion: number,
): Promise<ContractData> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}/send`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ expectedVersion }),
  });
  return handleResponse<ContractData>(res);
}

export async function requestContractRevision(
  token: string,
  contractId: string,
  note: string,
  expectedVersion: number,
): Promise<ContractData> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}/request-revision`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ note, expectedVersion }),
  });
  return handleResponse<ContractData>(res);
}

export async function approveContract(
  token: string,
  contractId: string,
  expectedVersion: number,
): Promise<ContractData> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}/approve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ expectedVersion }),
  });
  return handleResponse<ContractData>(res);
}

export async function downloadContractScanPage(token: string, contractId: string, page: number) {
  const res = await fetch(`${API_BASE}/contracts/${contractId}/scan-page/${page}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) return handleResponse<never>(res);
  return res.blob();
}

function isProtectedScanPageUrl(url?: string | null): boolean {
  return Boolean(url && /\/contracts\/[^/]+\/scan-page\/\d+/.test(url));
}

function inferExtensionFromMime(mimeType?: string): string {
  if (!mimeType) return 'bin';
  if (mimeType === 'application/pdf') return 'pdf';
  const subtype = mimeType.split('/')[1]?.split(';')[0];
  return subtype || 'bin';
}

/**
 * Fetches a contract scan page (using Bearer auth when pointing to the protected API)
 * and opens it in a new browser tab.
 */
export async function openContractScanPage(
  token: string,
  contractId: string,
  page: number,
  fallbackUrl?: string | null,
): Promise<void> {
  if (fallbackUrl && !isProtectedScanPageUrl(fallbackUrl)) {
    window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    return;
  }
  const popup = window.open('about:blank', '_blank');
  if (!popup) {
    throw new Error('Trình duyệt đang chặn cửa sổ mới. Vui lòng cho phép popup để xem bản scan.');
  }
  popup.opener = null;
  try {
    const blob = await downloadContractScanPage(token, contractId, page);
    const objectUrl = URL.createObjectURL(blob);
    popup.location.replace(objectUrl);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  } catch (err) {
    popup.close();
    throw err;
  }
}

/**
 * Fetches a contract scan page with Bearer auth and triggers a local file download.
 */
export async function saveContractScanPage(
  token: string,
  contractId: string,
  page: number,
  fileNameBase: string,
  fallbackUrl?: string | null,
): Promise<void> {
  if (fallbackUrl && !isProtectedScanPageUrl(fallbackUrl)) {
    const link = document.createElement('a');
    link.href = fallbackUrl;
    link.download = fileNameBase;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.click();
    return;
  }
  const blob = await downloadContractScanPage(token, contractId, page);
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = `${fileNameBase}.${inferExtensionFromMime(blob.type)}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
}

export interface ContractScanPage {
  pageNumber: number;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Hash: string;
  url: string;
  dataUrl?: string;
}

export async function uploadSignedContractFiles(
  token: string,
  contractId: string,
  files: File[],
  note?: string,
): Promise<ContractData | { pendingReview: true; reviewId: string }> {
  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }
  if (note && note.trim()) {
    formData.append('note', note.trim());
  }

  const res = await fetch(`${API_BASE}/contracts/${contractId}/upload-signed-scan`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });
  return handleResponse<ContractData | { pendingReview: true; reviewId: string }>(res);
}

export async function uploadSignedContract(
  token: string,
  contractId: string,
  signedPdfUrl: string,
  note?: string,
): Promise<ContractData> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}/upload-signed`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ signedPdfUrl, note }),
  });
  return handleResponse<ContractData>(res);
}

export interface ContractOtpResponse {
  success: boolean;
  message: string;
  destinationEmail: string;
  expiresAt: string;
  demoOtp?: string;
}

export type PublicContractVerification =
  | { verified: false; message?: string }
  | {
      verified: true;
      contractNumber: string;
      status: 'SIGNED' | 'CANCELLED';
      signingMethod: ContractSigningMethod;
      signedAt: string;
    };

export interface ContractSigningReadiness {
  ready: boolean;
  verificationUrl: string;
  message?: string;
  parties?: { candidateName: string; companyName: string; signerName: string };
}

export async function getContractSigningReadiness(token: string, contractId: string) {
  const response = await fetch(`${API_BASE}/contracts/${contractId}/signing-readiness`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  return handleResponse<ContractSigningReadiness>(response);
}

export async function requestContractOtp(
  token: string,
  contractId: string,
): Promise<ContractOtpResponse> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}/request-otp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  return handleResponse<ContractOtpResponse>(res);
}

export async function eSignContract(
  token: string,
  contractId: string,
  signatureDataUrl: string,
  otpCode: string,
  options?: {
    acceptedContractTerms?: boolean;
    acceptedPlatformTerms?: boolean;
    note?: string;
  },
): Promise<ContractData> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}/e-sign`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      signatureDataUrl,
      otpCode,
      acceptedContractTerms: options?.acceptedContractTerms ?? true,
      acceptedPlatformTerms: options?.acceptedPlatformTerms ?? true,
      note: options?.note,
    }),
  });
  return handleResponse<ContractData>(res);
}

export async function verifyContractPublic(
  contractNumber: string,
): Promise<PublicContractVerification> {
  const res = await fetch(`${API_BASE}/contracts/verify/${encodeURIComponent(contractNumber)}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
    },
  });
  return handleResponse<PublicContractVerification>(res);
}

export interface AdminContractsFilters {
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  signingMethod?: ContractSigningMethod | 'ALL';
  status?: ContractStatus | 'ALL';
  page?: number;
  limit?: number;
}

export type AdminContractSummary = Pick<ContractData,
  'id' | 'contractNumber' | 'jobTitle' | 'signingMethod' | 'status' | 'createdAt' | 'pdfSha256Hash'
> & {
  adminCandidateName: string | null;
  adminCandidateEmail: string | null;
  adminCompanyName: string | null;
};

export interface AdminContractsResponse {
  items: AdminContractSummary[];
  metrics: { electronicCount: number; manualCount: number; smartCaCount?: number; signedCount: number };
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ContractForensicDossier {
  contract: ContractData;
  isManual: boolean;
  isElectronic: boolean;
  enrichedHistories: Array<ContractHistoryItem & {
    performer?: { id: string; fullName: string; email: string; role: string } | null;
  }>;
  sanitizedOtps: Array<{
    id: string;
    email: string;
    createdAt: string;
    expiresAt: string;
    isUsed: boolean;
    attempts: number;
    maskedCode: string;
  }>;
  discrepancies: Array<{
    field: string;
    offerValue: any;
    contractValue: any;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
  }>;
  forensicSummary: {
    signingMethod: ContractSigningMethod;
    isSealed: boolean;
    sha256Hash?: string | null;
    status: ContractStatus;
    auditCertificate?: any;
    candidateSigned: boolean;
    candidateSignedAt?: string | null;
    employerSigned: boolean;
    employerSignedAt?: string | null;
    signedPdfUrl?: string | null;
    contractPdfUrl?: string | null;
  };
}

export async function getAdminContracts(
  token: string,
  filters?: AdminContractsFilters,
): Promise<AdminContractsResponse> {
  const params = new URLSearchParams();
  if (filters?.search) params.append('search', filters.search);
  if (filters?.signingMethod && filters.signingMethod !== 'ALL') params.append('signingMethod', filters.signingMethod);
  if (filters?.status && filters.status !== 'ALL') params.append('status', filters.status);
  if (filters?.page) params.append('page', String(filters.page));
  if (filters?.limit) params.append('limit', String(filters.limit));
  if (filters?.dateFrom) params.append('dateFrom', filters.dateFrom);
  if (filters?.dateTo) params.append('dateTo', filters.dateTo);

  const queryStr = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${API_BASE}/contracts/admin/all${queryStr}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  return handleResponse<AdminContractsResponse>(res);
}

export async function getContractForensics(
  token: string,
  contractId: string,
): Promise<ContractForensicDossier> {
  const res = await fetch(`${API_BASE}/contracts/admin/${contractId}/forensics`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  return handleResponse<ContractForensicDossier>(res);
}

// ==========================================
// MECHANISM 4: RECRUITMENT WARRANTY (BẢO HÀNH TUYỂN DỤNG B2B)
// ==========================================

export type WarrantyReason = 'NO_SHOW' | 'EARLY_RESIGNATION';
export type WarrantyCompensationType = 'CREDIT_REFUND' | 'AI_REPLACEMENT';
export type WarrantyClaimStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface WarrantyClaimInfo {
  id: string;
  claimNumber: string;
  contractId: string;
  recruiterUserId: string;
  companyId?: string | null;
  reason: WarrantyReason;
  compensationType: WarrantyCompensationType;
  status: WarrantyClaimStatus;
  note?: string | null;
  evidenceUrl?: string | null;
  creditRefunded: number;
  daysExtended: number;
  candidateResponse?: string | null;
  candidateRespondedAt?: string | null;
  adminNote?: string | null;
  resolvedByUserId?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  contract?: any;
  recruiterUser?: {
    id: string;
    fullName: string;
    email: string;
    phone?: string | null;
  };
  company?: {
    id: string;
    name: string;
    logoUrl?: string | null;
  };
}

export interface ContractWarrantyStatus {
  contractId: string;
  contractNumber: string;
  jobTitle: string;
  candidateName: string;
  candidateUserId?: string | null;
  startDate: string;
  warrantyEnd: string;
  daysRemaining: number;
  isWithinWindow: boolean;
  isSigned: boolean;
  isWarrantyClaimed: boolean;
  isEligible: boolean;
  existingClaim?: WarrantyClaimInfo | null;
}

export interface ClaimWarrantyInput {
  reason: WarrantyReason;
  compensationType?: WarrantyCompensationType;
  note?: string;
  evidenceUrl?: string;
}

export async function getContractWarrantyStatus(
  token: string,
  contractId: string,
): Promise<ContractWarrantyStatus> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}/warranty/status`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  return handleResponse<ContractWarrantyStatus>(res);
}

export async function claimContractWarranty(
  token: string,
  contractId: string,
  input: ClaimWarrantyInput,
): Promise<WarrantyClaimInfo> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}/warranty/claim`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  return handleResponse<WarrantyClaimInfo>(res);
}

export async function candidateRespondWarranty(
  token: string,
  contractId: string,
  feedback: string,
  evidenceUrl?: string,
): Promise<WarrantyClaimInfo> {
  const res = await fetch(`${API_BASE}/contracts/${contractId}/warranty/candidate-feedback`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ feedback, evidenceUrl }),
  });
  return handleResponse<WarrantyClaimInfo>(res);
}

export interface AdminWarrantyClaimsResponse {
  items: WarrantyClaimInfo[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  metrics: {
    pending: number;
    approved: number;
    rejected: number;
  };
}

export async function getAdminWarrantyClaims(
  token: string,
  filters?: {
    status?: WarrantyClaimStatus | 'ALL';
    dateFrom?: string;
    dateTo?: string;
    search?: string;
    page?: number;
    limit?: number;
  },
): Promise<AdminWarrantyClaimsResponse> {
  const params = new URLSearchParams();
  if (filters?.search) params.append('search', filters.search);
  if (filters?.status && filters.status !== 'ALL') params.append('status', filters.status);
  if (filters?.page) params.append('page', String(filters.page));
  if (filters?.limit) params.append('limit', String(filters.limit));
  if (filters?.dateFrom) params.append('dateFrom', filters.dateFrom);
  if (filters?.dateTo) params.append('dateTo', filters.dateTo);

  const queryStr = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${API_BASE}/contracts/admin/warranty-claims${queryStr}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  return handleResponse<AdminWarrantyClaimsResponse>(res);
}

export async function getAdminWarrantyClaimDetail(
  token: string,
  claimId: string,
): Promise<WarrantyClaimInfo> {
  const res = await fetch(`${API_BASE}/contracts/admin/warranty-claims/${claimId}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  return handleResponse<WarrantyClaimInfo>(res);
}

export async function adminApproveWarranty(
  token: string,
  claimId: string,
  adminNote?: string,
): Promise<WarrantyClaimInfo> {
  const res = await fetch(`${API_BASE}/contracts/admin/warranty-claims/${claimId}/approve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ adminNote }),
  });
  return handleResponse<WarrantyClaimInfo>(res);
}

export async function adminRejectWarranty(
  token: string,
  claimId: string,
  adminNote?: string,
): Promise<WarrantyClaimInfo> {
  const res = await fetch(`${API_BASE}/contracts/admin/warranty-claims/${claimId}/reject`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ adminNote }),
  });
  return handleResponse<WarrantyClaimInfo>(res);
}


export async function requestSmartCa<T>(token: string, path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init?.body === 'string') headers.set('Content-Type', 'application/json');
  const response = await fetch(`${API_BASE}/contracts/smartca/${path}`, { ...init, headers, cache: 'no-store' });
  return handleResponse<T>(response);
}

export async function uploadSmartCaPdf(token: string, file: File) {
  const body = new FormData();
  body.append('file', file);
  return requestSmartCa<{ reference: string; fileName: string }>(token, 'pdf', { method: 'POST', body });
}
