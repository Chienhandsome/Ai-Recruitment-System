export interface JobSkillData {
  id: string;
  skillId: string;
  requirementType: string;
  skill: {
    id: string;
    name: string;
  };
}

export interface JobPostingData {
  id: string;
  jobCode: string;
  title: string;
  departmentId?: string;
  department?: {
    id: string;
    name: string;
  };
  description: string;
  employmentType: string;
  experienceLevel?: string;
  levelRequirementMode?: 'ADVISORY' | 'REQUIRED';
  publishedAt?: string | null;
  moderationApprovedAt?: string | null;
  moderationLockedAt?: string | null;
  moderationReason?: string | null;
  status: string;
  requiredExperienceYears?: number;
  autoShortlistThreshold?: number;
  autoRejectThreshold?: number;
  rejectOnMissingMandatory?: boolean;
  skillWeight?: number;
  experienceWeight?: number;
  educationWeight?: number;
  otherWeight?: number;
  workingModel?: string;
  requiresProofOfWork?: boolean;
  proofOfWorkType?: string;
  requirements?: string;
  minSalary?: number;
  maxSalary?: number;
  currency?: string;
  jobCertificates?: { id?: string; certificateName: string; requirementType?: string }[];
  jobLanguages?: { id?: string; language: string; proficiency?: string | null; requirementType?: string }[];
  languages?: { id?: string; language: string; proficiency?: string | null; requirementType?: string }[];
  categoryId?: string;
  category?: {
    id: string;
    name: string;
    slug: string;
  };
  location?: string;
  expiryDate?: string;
  targetHires?: number;
  autoCloseOnQuota?: boolean;
  closeReason?: 'QUOTA_REACHED' | 'EXPIRED' | 'MANUAL_HR' | 'APPLICANT_CAP_REACHED' | null;
  closedAt?: string | null;
  hiredCount?: number;
  createdAt: string;
  jobSkills?: JobSkillData[];
  applications?: any[];
  _count?: {
    applications: number;
  };
}

export interface JobCategoryData {
  id: string;
  name: string;
  slug: string;
}

export interface SkillItemData {
  id: string;
  name: string;
  categoryId: string;
  type: string;
  category?: JobCategoryData;
}

export interface JobsResponse {
  data: JobPostingData[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export type ApplicationStage =
  | 'RECEIVED'
  | 'SCREENING'
  | 'SHORTLISTED'
  | 'INTERVIEW_SCHEDULED'
  | 'INTERVIEWED'
  | 'OFFERED'
  | 'HIRED'
  | 'REJECTED'
  | 'WITHDRAWN';

export type ApplicationProcessingStatus =
  | 'UPLOADED'
  | 'QUEUED'
  | 'PARSING'
  | 'NORMALIZING'
  | 'MATCHING'
  | 'SCORING'
  | 'COMPLETED'
  | 'FAILED';

export type HrDecision = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CONSIDER';

export interface RecruiterApplicationListItem {
  id: string;
  job: { id: string; jobCode: string; title: string };
  candidate: {
    id: string;
    fullName: string | null;
    email: string;
    avatarUrl: string | null;
    desiredTitle: string | null;
  };
  currentStage: ApplicationStage;
  hrDecision: HrDecision;
  processingStatus: ApplicationProcessingStatus;
  latestAiResult: {
    overallScore: number;
    matchLevel: 'LOW' | 'MEDIUM' | 'HIGH';
    confidenceScore: number | null;
    version: number;
  } | null;
  appliedAt: string;
  updatedAt: string;
  allowedTransitions: ApplicationStage[];
}

export interface RecruiterApplicationsResponse {
  data: RecruiterApplicationListItem[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface RecruiterApplicationDetail {
  id: string;
  job: JobPostingData;
  candidate: {
    id: string;
    fullName: string | null;
    email: string;
    phone: string | null;
    avatarUrl: string | null;
    desiredTitle: string | null;
  };
  currentStage: ApplicationStage;
  hrDecision: HrDecision;
  hrNotes: string | null;
  processingStatus: ApplicationProcessingStatus;
  evaluationError: string | null;
  profileSnapshot: Record<string, unknown> | null;
  latestAiResult: Record<string, unknown> | null;
  interviews?: import('./interview-api').InterviewData[];
  interviewProcess?: import('./interview-api').InterviewProcessData | null;
  offer?: import('./offer-api').OfferData | null;
  statusHistories: Array<{
    id: string;
    previousStage: ApplicationStage | null;
    newStage: ApplicationStage;
    changedByUserId: string | null;
    note: string | null;
    createdAt: string;
  }>;
  appliedAt: string;
  updatedAt: string;
  allowedTransitions: ApplicationStage[];
}

export interface UpdateApplicationStageResponse {
  id: string;
  previousStage: ApplicationStage;
  currentStage: ApplicationStage;
  hrDecision: HrDecision;
  hrNotes: string | null;
  updatedAt: string;
  allowedTransitions: ApplicationStage[];
}

export class RecruiterApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'RecruiterApiError';
  }
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

async function readRecruiterApiError(response: Response, fallback: string) {
  try {
    const payload = (await response.json()) as { message?: string | string[] };
    if (Array.isArray(payload.message)) return payload.message.join(', ');
    return payload.message || fallback;
  } catch {
    return fallback;
  }
}

export interface RecruiterProfileData {
  id: string;
  userId: string;
  companyId: string | null;
  departmentId: string | null;
  title: string | null;
  company?: {
    id: string;
    name: string;
    logoUrl?: string;
  };
  department?: {
    id: string;
    name: string;
  };
  user?: {
    fullName: string | null;
    avatarUrl: string | null;
    email: string;
    phone?: string | null;
    birthDay?: string | null;
  };
}

export interface RecruiterDashboardStats {
  totalActiveJobs: number;
  totalCandidates: number;
  newApplicationsToday: number;
}

export async function getRecruiterProfile(token: string): Promise<RecruiterProfileData> {
  const res = await fetch(`${API_URL}/recruiters/profile`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: 'no-store',
  });

  if (!res.ok) {
    const text = await res.text();
    console.error(`Failed to fetch recruiter profile. Status: ${res.status}. Body: ${text}`);
    throw new Error('Failed to fetch recruiter profile');
  }

  return res.json();
}

export async function getRecruiterDashboardStats(token: string): Promise<RecruiterDashboardStats> {
  const res = await fetch(`${API_URL}/recruiters/dashboard/stats`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    next: { revalidate: 0 }, // Dynamic for dashboard
  });

  if (!res.ok) {
    throw new Error('Failed to fetch recruiter dashboard stats');
  }

  return res.json();
}

export async function updateRecruiterProfile(
  token: string,
  data: {
    title?: string;
    fullName?: string;
    phone?: string;
    birthDay?: string;
    avatarUrl?: string;
  },
): Promise<RecruiterProfileData> {
  const res = await fetch(`${API_URL}/recruiters/profile`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    throw new Error('Failed to update recruiter profile');
  }

  return res.json();
}

export async function getRecruiterJobs(
  token: string,
  params?: { page?: number; limit?: number; status?: string; search?: string },
  options?: { signal?: AbortSignal },
): Promise<JobsResponse> {
  if (!token || !token.trim()) {
    throw new RecruiterApiError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 401);
  }

  const query = new URLSearchParams();
  if (params?.page) query.append('page', params.page.toString());
  if (params?.limit) query.append('limit', params.limit.toString());
  if (params?.status) query.append('status', params.status);
  if (params?.search) query.append('search', params.search);

  const res = await fetch(`${API_URL}/jobs?${query.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    signal: options?.signal,
    next: { revalidate: 0 },
  });

  if (!res.ok) {
    const fallback =
      res.status === 401 || res.status === 403
        ? 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.'
        : `Không thể tải danh sách tin tuyển dụng (${res.status}).`;
    throw new RecruiterApiError(await readRecruiterApiError(res, fallback), res.status);
  }

  return await res.json();
}

export async function createRecruiterJob(
  token: string,
  data: Record<string, unknown>,
): Promise<JobPostingData> {
  const res = await fetch(`${API_URL}/jobs`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to create job: ${text}`);
  }

  return res.json();
}

export async function updateRecruiterJob(
  token: string,
  jobId: string,
  data: Record<string, unknown>,
): Promise<JobPostingData> {
  const res = await fetch(`${API_URL}/jobs/${jobId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    throw new RecruiterApiError(await readRecruiterApiError(res, 'Không thể cập nhật tin tuyển dụng.'), res.status);
  }

  return res.json();
}

export async function adjustJobQuota(
  token: string,
  jobId: string,
  data: { targetHires: number; reopenIfClosed?: boolean },
): Promise<JobPostingData> {
  const res = await fetch(`${API_URL}/jobs/${jobId}/adjust-quota`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    const text = await res.text();
    let message = 'Failed to adjust job quota';
    try {
      const parsed = JSON.parse(text);
      if (parsed.message) message = parsed.message;
    } catch { }
    throw new Error(message);
  }

  return res.json();
}

export async function extendJobExpiry(
  token: string,
  jobId: string,
  data: { expiryDate: string; reopenIfClosed?: boolean },
): Promise<JobPostingData> {
  const res = await fetch(`${API_URL}/jobs/${jobId}/extend-expiry`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    const text = await res.text();
    let message = 'Failed to extend job expiry';
    try {
      const parsed = JSON.parse(text);
      if (parsed.message) message = parsed.message;
    } catch { }
    throw new Error(message);
  }

  return res.json();
}

export async function getRecruiterJobDetail(token: string, jobId: string): Promise<JobPostingData> {
  if (!jobId?.trim()) {
    throw new Error('Thiếu mã tin tuyển dụng hợp lệ');
  }

  const res = await fetch(`${API_URL}/jobs/${jobId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new RecruiterApiError(
      await readRecruiterApiError(res, 'Failed to fetch job detail'),
      res.status,
    );
  }

  return res.json();
}

export async function getRecruiterApplications(
  token: string,
  query: {
    jobId?: string;
    stage?: ApplicationStage;
    processingStatus?: ApplicationProcessingStatus;
    minScore?: number;
    maxScore?: number;
    search?: string;
    sortBy?: 'AI_SCORE' | 'APPLIED_AT' | 'UPDATED_AT';
    sortOrder?: 'ASC' | 'DESC';
    page?: number;
    limit?: number;
  } = {},
): Promise<RecruiterApplicationsResponse> {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== '') params.set(key, String(value));
  });
  const response = await fetch(`${API_URL}/applications?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new RecruiterApiError(
      await readRecruiterApiError(response, 'Không thể tải danh sách ứng viên'),
      response.status,
    );
  }
  return response.json();
}

export async function getRecruiterApplicationDetail(
  token: string,
  applicationId: string,
): Promise<RecruiterApplicationDetail> {
  const response = await fetch(`${API_URL}/applications/${applicationId}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new RecruiterApiError(
      await readRecruiterApiError(response, 'Không thể tải hồ sơ ứng viên'),
      response.status,
    );
  }
  return response.json();
}

export async function updateApplicationStage(
  token: string,
  applicationId: string,
  input: {
    targetStage: ApplicationStage;
    expectedStage: ApplicationStage;
    note?: string;
    hrNotes?: string;
  },
): Promise<UpdateApplicationStageResponse> {
  const response = await fetch(`${API_URL}/applications/${applicationId}/stage`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw new RecruiterApiError(
      await readRecruiterApiError(response, 'Không thể cập nhật trạng thái hồ sơ'),
      response.status,
    );
  }
  return response.json();
}

export async function deleteRecruiterApplication(
  token: string,
  applicationId: string,
): Promise<void> {
  const response = await fetch(`${API_URL}/applications/${applicationId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new RecruiterApiError(
      await readRecruiterApiError(response, 'Không thể xóa hồ sơ ứng tuyển'),
      response.status,
    );
  }
}

export async function deleteRecruiterJob(token: string, jobId: string): Promise<void> {
  const res = await fetch(`${API_URL}/jobs/${jobId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to delete job: ${text}`);
  }
}

export async function getJobCategories(): Promise<JobCategoryData[]> {
  const res = await fetch(`${API_URL}/job-categories`, {
    cache: 'no-store',
  });
  if (!res.ok) return [];
  return res.json();
}

export async function getSkillsByCategory(
  categoryId?: string,
  search?: string,
): Promise<SkillItemData[]> {
  const query = new URLSearchParams();
  if (categoryId) query.append('categoryId', categoryId);
  if (search) query.append('search', search);

  const res = await fetch(`${API_URL}/skills?${query.toString()}`, {
    cache: 'no-store',
  });
  if (!res.ok) return [];
  return res.json();
}

export async function createCustomSkill(
  token: string,
  data: { name: string; categoryId: string },
): Promise<SkillItemData> {
  const res = await fetch(`${API_URL}/skills`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });

  if (!res.ok) {
    throw new Error('Failed to create custom skill');
  }

  return res.json();
}

export interface FunnelStageData {
  stage: string;
  label: string;
  count: number;
  percentage: number;
}

export interface ScoreDistributionData {
  range: string;
  label: string;
  count: number;
  percentage: number;
  color: string;
}

export interface UpcomingInterviewItem {
  id: string;
  title: string;
  type: string;
  scheduledAt: string;
  durationMinutes: number;
  locationOrLink?: string | null;
  candidate: {
    id: string;
    fullName: string;
    avatarUrl?: string | null;
    email: string;
    phone?: string | null;
  };
  job: {
    id: string;
    title: string;
  };
}

export interface TopSkillStat {
  skill: string;
  demandCount: number;
  matchRate: number;
}

export interface RecruiterAnalyticsData {
  kpis: {
    totalActiveJobs: number;
    totalApplications: number;
    newApplicationsToday: number;
    newApplicationsThisWeek: number;
    totalInterviews: number;
    totalHired: number;
    avgAiScore: number;
    hireConversionRate: number;
  };
  funnel: FunnelStageData[];
  scoreDistribution: ScoreDistributionData[];
  upcomingInterviews: UpcomingInterviewItem[];
  topSkills: TopSkillStat[];
}

export interface ActionQueueItem {
  jobId: string;
  jobCode: string;
  title: string;
  departmentName: string;
  totalApplications: number;
  newCount: number;
  highMatchCount: number;
  pendingReviewCount: number;
  rescheduleCount: number;
  autoShortlistThreshold: number;
}

export interface PendingCandidateActionItem {
  applicationId: string;
  candidateId: string;
  candidateName: string;
  avatarUrl?: string | null;
  jobId: string;
  jobTitle: string;
  jobCode: string;
  currentStage: ApplicationStage;
  actionType: 'AI_INTERVIEW_REVIEW' | 'RESCHEDULE_REQUEST' | 'NEW_APPLICATION' | 'PENDING_REVIEW';
  actionLabel: string;
  aiScore?: number | null;
  appliedAt: string;
  updatedAt: string;
  rescheduleNote?: string | null;
  rescheduleDate?: string | null;
  rescheduleInterviewId?: string | null;
}

export interface RecruiterActionHubData {
  kpis: {
    openJobs: number;
    totalApplications: number;
    pendingActions: number;
    upcomingInterviews: number;
  };
  todayInterviews: UpcomingInterviewItem[];
  upcomingInterviews: UpcomingInterviewItem[];
  actionQueue: ActionQueueItem[];
  pendingCandidateActions?: PendingCandidateActionItem[];
}

export async function getRecruiterActionHub(
  token: string,
  jobId?: string,
): Promise<RecruiterActionHubData> {
  const query = new URLSearchParams();
  if (jobId) query.set('jobId', jobId);

  const res = await fetch(`${API_URL}/recruiters/dashboard/action-hub?${query.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error('Failed to load recruiter action hub data');
  }

  return res.json();
}

export async function getRecruiterAnalytics(
  token: string,
  jobId?: string,
): Promise<RecruiterAnalyticsData> {
  const query = new URLSearchParams();
  if (jobId) query.set('jobId', jobId);

  const res = await fetch(`${API_URL}/recruiters/dashboard/analytics?${query.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });

  if (res.status === 403) {
    const errBody = await res.json().catch(() => null);
    const message = errBody?.message || 'Feature recruitmentStats is not included in current plan';
    throw Object.assign(new Error(message), { status: 403 });
  }

  if (!res.ok) {
    throw new Error('Failed to load recruiter analytics');
  }

  return res.json();
}

/** Signed, short-lived link to the original CV file submitted with an application. */
export async function getApplicationResumeFileLink(
  token: string,
  applicationId: string,
): Promise<{ url: string; fileName: string; mimeType: string; expiresAt: string }> {
  const res = await fetch(`${API_URL}/applications/${applicationId}/resume-file`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new RecruiterApiError(
      await readRecruiterApiError(res, 'Không thể lấy tệp CV gốc'),
      res.status,
    );
  }
  return res.json();
}
