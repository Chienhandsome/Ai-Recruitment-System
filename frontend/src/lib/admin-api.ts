const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001/api";

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface SkillCategoryData {
  id: string;
  name: string;
  slug?: string;
}

export interface SkillAliasData {
  id: string;
  aliasName: string;
}

export interface SkillData {
  id: string;
  name: string;
  normalizedName: string;
  categoryId: string;
  category?: SkillCategoryData;
  aliases?: SkillAliasData[];
  skillAliases?: SkillAliasData[];
  type: string;
  status: string;
}

export interface UnrecognizedSkillData {
  id: string;
  rawSkillName: string;
  normalizedName?: string | null;
  categoryHint?: string | null;
  frequency: number;
  status: string;
  createdAt: string;
}

export interface AdminDashboardStatsData {
  overview: {
    totalUsers: number;
    totalCandidates: number;
    totalRecruiters: number;
    totalCompanies?: number;
    totalJobs: number;
    activeJobs: number;
    totalSkills: number;
    totalSkillCategories: number;
    pendingUnrecognizedSkills: number;
    totalApplications: number;
  };
  stageBreakdown?: Array<{
    stage: string;
    count: number;
  }>;
  recentJobs: Array<{
    id: string;
    title: string;
    jobCode: string;
    department: string;
    company: string;
    status: string;
    createdAt: string;
  }>;
  topUnrecognizedSkills: Array<{
    id: string;
    rawSkillName: string;
    frequency: number;
    createdAt: string;
  }>;
}

export interface AdminJobData {
  id: string;
  jobCode: string;
  title: string;
  company: string | null;
  department: string;
  employmentType: string;
  experienceLevel: string;
  workingModel?: string;
  requiredExperienceYears?: number | null;
  expiryDate?: string | null;
  submittedAt?: string | null;
  submittedBy?: { fullName: string; email: string } | null;
  moderationReason?: string | null;
  moderationLockedAt?: string | null;
  description: string;
  requirements?: string | null;
  benefits?: string | null;
  status: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  currency: string;
  location: string | null;
  postedDate: string;
  skills: string[];
}

export interface AdminUserData {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  status: string;
  roles: string[];
  companyName?: string;
  createdAt: string;
  lastLoginAt?: string;
}

export async function fetchAdminDashboardStats(token: string): Promise<AdminDashboardStatsData> {
  const url = `${API_URL}/admin/stats`;
  console.log("[admin-api] Fetching Admin Dashboard stats from:", url);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store"
  });
  if (!res.ok) {
    const text = await res.text();
    console.error("[admin-api] fetchAdminDashboardStats failed:", res.status, text);
    throw new Error(`Không thể nạp thống kê Dashboard (${res.status})`);
  }
  return res.json();
}

export async function fetchAdminJobs(
  token: string,
  status?: string,
  search?: string,
  page: number = 1,
  limit: number = 10,
  signal?: AbortSignal
): Promise<PaginatedResponse<AdminJobData>> {
  const params = new URLSearchParams();
  if (status && status !== "ALL") params.append("status", status);
  if (search) params.append("search", search);
  params.append("page", String(page));
  params.append("limit", String(limit));

  const url = `${API_URL}/admin/jobs?${params.toString()}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal
  });
  if (!res.ok) {
    const text = await res.text();
    console.error("[admin-api] fetchAdminJobs failed:", res.status, text);
    throw new Error(`Không thể nạp danh sách tin tuyển dụng (${res.status})`);
  }
  const json = await res.json();
  if (Array.isArray(json)) {
    return {
      data: json,
      meta: { total: json.length, page: 1, limit: json.length, totalPages: 1 }
    };
  }
  return json;
}

export async function updateAdminJobStatus(
  token: string,
  jobId: string,
  status: string,
  reason?: string
): Promise<AdminJobData> {
  const res = await fetch(`${API_URL}/admin/jobs/${jobId}/status`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ status, reason })
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null); throw new Error(body?.message || 'Không thể cập nhật trạng thái tin tuyển dụng.');
  }
  return res.json();
}

export async function deleteAdminJob(token: string, jobId: string): Promise<void> {
  const res = await fetch(`${API_URL}/admin/jobs/${jobId}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể xóa bài đăng tuyển dụng (${res.status}): ${text}`);
  }
}

// --- USER MANAGEMENT FETCHERS ---

export async function fetchAdminUsers(
  token: string,
  role?: string,
  status?: string,
  search?: string,
  page: number = 1,
  limit: number = 10
): Promise<PaginatedResponse<AdminUserData>> {
  const params = new URLSearchParams();
  if (role && role !== "ALL") params.append("role", role);
  if (status && status !== "ALL") params.append("status", status);
  if (search) params.append("search", search);
  params.append("page", String(page));
  params.append("limit", String(limit));

  const url = `${API_URL}/admin/users?${params.toString()}`;
  console.log("[admin-api] Fetching Admin users from:", url);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store"
  });
  if (!res.ok) {
    const text = await res.text();
    console.error("[admin-api] fetchAdminUsers failed:", res.status, text);
    throw new Error(`Không thể nạp danh sách người dùng (${res.status})`);
  }
  const json = await res.json();
  if (Array.isArray(json)) {
    return {
      data: json,
      meta: { total: json.length, page: 1, limit: json.length, totalPages: 1 }
    };
  }
  return json;
}

export async function updateAdminUserStatus(
  token: string,
  userId: string,
  status: string
): Promise<AdminUserData> {
  const res = await fetch(`${API_URL}/admin/users/${userId}/status`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ status })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể cập nhật trạng thái tài khoản (${res.status}): ${text}`);
  }
  return res.json();
}

export async function deleteAdminUser(token: string, userId: string): Promise<void> {
  const res = await fetch(`${API_URL}/admin/users/${userId}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể xóa tài khoản (${res.status}): ${text}`);
  }
}

export async function fetchSkills(categoryId?: string, search?: string): Promise<SkillData[]> {
  const params = new URLSearchParams();
  if (categoryId) params.append("categoryId", categoryId);
  if (search) params.append("search", search);

  const url = `${API_URL}/skills?${params.toString()}`;
  console.log("[admin-api] Fetching skills from:", url);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const text = await res.text();
    console.error("[admin-api] fetchSkills failed:", res.status, text);
    throw new Error(`Không thể tải danh sách kỹ năng (${res.status})`);
  }
  const data = await res.json();
  return data.map((item: SkillData) => ({
    ...item,
    aliases: item.skillAliases ?? item.aliases ?? []
  }));
}

export async function fetchCategories(): Promise<SkillCategoryData[]> {
  const url = `${API_URL}/categories`;
  console.log("[admin-api] Fetching categories from:", url);
  const res = await fetch(url);
  if (!res.ok) {
    const text = await res.text();
    console.error("[admin-api] fetchCategories failed:", res.status, text);
    throw new Error(`Không thể tải danh mục kỹ năng (${res.status})`);
  }
  return res.json();
}

export async function createNewSkill(
  token: string,
  name: string,
  categoryId: string
): Promise<SkillData> {
  const res = await fetch(`${API_URL}/skills`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ name, categoryId })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể tạo kỹ năng mới (${res.status}): ${text}`);
  }
  return res.json();
}

export async function updateSkill(
  token: string,
  id: string,
  data: { name?: string; categoryId?: string; type?: "HARD" | "SOFT" }
): Promise<SkillData> {
  const res = await fetch(`${API_URL}/skills/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể cập nhật kỹ năng (${res.status}): ${text}`);
  }
  return res.json();
}

export async function addSkillAlias(
  token: string,
  skillId: string,
  aliasName: string
): Promise<SkillAliasData> {
  const res = await fetch(`${API_URL}/skills/${skillId}/aliases`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ aliasName })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể thêm Alias (${res.status}): ${text}`);
  }
  return res.json();
}

export async function deleteSkillAlias(token: string, aliasId: string): Promise<void> {
  const res = await fetch(`${API_URL}/skills/aliases/${aliasId}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể xóa Alias (${res.status}): ${text}`);
  }
}

export async function fetchUnrecognizedSkills(token?: string): Promise<UnrecognizedSkillData[]> {
  let resolvedToken = token;
  if (!resolvedToken) {
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    resolvedToken = data.session?.access_token ?? "";
  }
  const url = `${API_URL}/skills/unrecognized`;
  console.log("[admin-api] Fetching unrecognized skills from:", url);
  const res = await fetch(url, {
    headers: resolvedToken ? { Authorization: `Bearer ${resolvedToken}` } : {},
    cache: "no-store"
  });
  if (!res.ok) {
    const text = await res.text();
    console.error("[admin-api] fetchUnrecognizedSkills failed:", res.status, text);
    throw new Error(`Không thể tải danh sách từ khóa chưa nhận diện (${res.status})`);
  }
  return res.json();
}

export async function mapUnrecognizedSkill(
  token: string,
  id: string,
  targetSkillId: string
): Promise<void> {
  const res = await fetch(`${API_URL}/skills/unrecognized/${id}/map`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ targetSkillId })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể map từ khóa (${res.status}): ${text}`);
  }
}

export async function approveUnrecognizedSkill(
  token: string,
  id: string,
  categoryId: string
): Promise<SkillData> {
  const res = await fetch(`${API_URL}/skills/unrecognized/${id}/approve`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ categoryId })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể phê duyệt từ khóa (${res.status}): ${text}`);
  }
  return res.json();
}

export async function rejectUnrecognizedSkill(token: string, id: string): Promise<void> {
  const res = await fetch(`${API_URL}/skills/unrecognized/${id}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể loại bỏ từ khóa (${res.status}): ${text}`);
  }
}

export type CompanyVerificationStatus = "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED";

export interface AdminCompanyData {
  id: string;
  name: string;
  code: string | null;
  logoUrl: string | null;
  website: string | null;
  address: string | null;
  description: string | null;
  taxCode: string | null;
  businessLicenseUrl: string | null;
  status: CompanyVerificationStatus;
  rejectionReason: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  verifiedBy?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
  _count: {
    recruiterProfiles: number;
    departments: number;
  };
}

export interface AdminCompanyDetail extends AdminCompanyData {
  departments: Array<{
    id: string;
    name: string;
    code: string;
    status: string;
    createdAt: string;
  }>;
  recruiterProfiles: Array<{
    id: string;
    title: string | null;
    user: {
      id: string;
      fullName: string;
      email: string;
      phone: string | null;
      avatarUrl: string | null;
      status: string;
      createdAt: string;
    };
    _count: {
      jobPostings: number;
    };
  }>;
}

export async function fetchAdminCompanies(
  token: string,
  status = "ALL",
  search = "",
  page = 1,
  limit = 10,
  signal?: AbortSignal
): Promise<PaginatedResponse<AdminCompanyData>> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (status && status !== "ALL") params.set("status", status);
  if (search.trim()) params.set("search", search.trim());

  const res = await fetch(`${API_URL}/admin/companies?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể lấy danh sách công ty (${res.status}): ${text}`);
  }
  const json = await res.json();
  if (Array.isArray(json)) {
    return {
      data: json,
      meta: { total: json.length, page: 1, limit: json.length || 10, totalPages: 1 },
    };
  }
  return json;
}

export async function fetchAdminCompanyDetail(
  token: string,
  id: string
): Promise<AdminCompanyDetail> {
  const res = await fetch(`${API_URL}/admin/companies/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể lấy chi tiết công ty (${res.status}): ${text}`);
  }
  return res.json();
}

export async function verifyAdminCompany(
  token: string,
  id: string,
  status: "VERIFIED" | "REJECTED",
  rejectionReason?: string
): Promise<AdminCompanyData> {
  const res = await fetch(`${API_URL}/admin/companies/${id}/verify`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ status, rejectionReason }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể cập nhật xác thực (${res.status}): ${text}`);
  }
  return res.json();
}

export async function updateAdminCompanyStatus(
  token: string,
  id: string,
  status: CompanyVerificationStatus
): Promise<AdminCompanyData> {
  const res = await fetch(`${API_URL}/admin/companies/${id}/status`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể cập nhật trạng thái (${res.status}): ${text}`);
  }
  return res.json();
}

export async function deleteAdminCompany(
  token: string,
  id: string
): Promise<void> {
  const res = await fetch(`${API_URL}/admin/companies/${id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể xóa công ty (${res.status}): ${text}`);
  }
}

export interface AdminApplicationData {
  id: string;
  jobId: string;
  candidateId: string;
  resumeId: string;
  currentStage: string;
  hrDecision: string;
  hrNotes: string | null;
  processingStatus: string;
  appliedAt: string;
  updatedAt: string;
  candidate: {
    id: string;
    desiredTitle: string | null;
    user: {
      id: string;
      fullName: string;
      email: string;
      phone: string | null;
      avatarUrl: string | null;
    };
  };
  job: {
    id: string;
    jobCode: string;
    title: string;
    employmentType: string;
    location: string | null;
    recruiter: {
      company: {
        id: string;
        name: string;
        logoUrl: string | null;
      } | null;
    };
  };
  resume: {
    id: string;
    originalFileName: string;
    storageBucket: string;
    objectPath: string;
    fileSizeBytes: number;
    mimeType: string;
    parsingStatus: string;
  };
  aiMatchingResults: Array<{
    id: string;
    overallScore: number;
    matchLevel: string;
    skillScore: number | null;
    experienceScore: number | null;
    educationScore: number | null;
    reasoningSummary: string | null;
  }>;
  contract: {
    id: string;
    contractNumber: string;
    status: string;
  } | null;
  disputes: Array<{
    id: string;
    status: string;
    title: string;
  }>;
}

export interface AdminApplicationDetail extends AdminApplicationData {
  candidate: {
    id: string;
    desiredTitle: string | null;
    user: {
      id: string;
      fullName: string;
      email: string;
      phone: string | null;
      avatarUrl: string | null;
      createdAt: string;
    };
  };
  job: {
    id: string;
    jobCode: string;
    title: string;
    employmentType: string;
    location: string | null;
    recruiter: {
      company: {
        id: string;
        name: string;
        logoUrl: string | null;
      } | null;
      user: {
        fullName: string;
        email: string;
      };
    };
  };
  statusHistories: Array<{
    id: string;
    fromStage: string | null;
    toStage: string;
    note: string | null;
    createdAt: string;
  }>;
  interviews: Array<{
    id: string;
    roundNumber: number;
    title: string;
    scheduledAt: string;
    status: string;
    result: string | null;
  }>;
}

export async function fetchAdminApplications(
  token: string,
  status = "ALL",
  search = "",
  jobId = "",
  page = 1,
  limit = 10,
  signal?: AbortSignal
): Promise<PaginatedResponse<AdminApplicationData>> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (status && status !== "ALL") params.set("status", status);
  if (search.trim()) params.set("search", search.trim());
  if (jobId) params.set("jobId", jobId);

  const res = await fetch(`${API_URL}/admin/applications?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể lấy danh sách ứng tuyển (${res.status}): ${text}`);
  }
  const json = await res.json();
  if (Array.isArray(json)) {
    return {
      data: json,
      meta: { total: json.length, page: 1, limit: json.length || 10, totalPages: 1 },
    };
  }
  return json;
}

export async function fetchAdminApplicationDetail(
  token: string,
  id: string
): Promise<AdminApplicationDetail> {
  const res = await fetch(`${API_URL}/admin/applications/${id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể lấy chi tiết đơn ứng tuyển (${res.status}): ${text}`);
  }
  return res.json();
}

export interface AdminAuditLogData {
  id: string;
  userId: string | null;
  action: string;
  entityName: string;
  entityId: string | null;
  oldValues: any;
  newValues: any;
  ipAddress: string | null;
  createdAt: string;
  user: {
    id: string;
    fullName: string;
    email: string;
  } | null;
}

export async function fetchAdminAuditLogs(
  token: string,
  action = "ALL",
  search = "",
  page = 1,
  limit = 10,
  signal?: AbortSignal
): Promise<PaginatedResponse<AdminAuditLogData>> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (action && action !== "ALL") params.set("action", action);
  if (search.trim()) params.set("search", search.trim());

  const res = await fetch(`${API_URL}/admin/audit-logs?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể lấy nhật ký kiểm toán (${res.status}): ${text}`);
  }
  return res.json();
}

export async function updateAdminUserRoles(
  token: string,
  userId: string,
  roles: string[]
): Promise<void> {
  const res = await fetch(`${API_URL}/admin/users/${userId}/roles`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ roles }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể cập nhật vai trò (${res.status}): ${text}`);
  }
}

export async function forceLogoutAdminUser(
  token: string,
  userId: string
): Promise<void> {
  const res = await fetch(`${API_URL}/admin/users/${userId}/force-logout`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Không thể thu hồi phiên (${res.status}): ${text}`);
  }
}
