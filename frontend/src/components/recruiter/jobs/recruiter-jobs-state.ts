export interface TrackedJobsRequest {
  requestId: number;
  signal: AbortSignal;
}

export interface JobsRequestTracker {
  nextRequest: () => TrackedJobsRequest;
  isCurrent: (requestId: number, signal: AbortSignal) => boolean;
  abortCurrent: () => void;
}

export function createJobsRequestTracker(): JobsRequestTracker {
  let latestRequestId = 0;
  let activeController: AbortController | null = null;

  return {
    nextRequest() {
      activeController?.abort();
      activeController = new AbortController();
      latestRequestId += 1;
      return {
        requestId: latestRequestId,
        signal: activeController.signal,
      };
    },
    isCurrent(requestId: number, signal: AbortSignal) {
      return requestId === latestRequestId && !signal.aborted;
    },
    abortCurrent() {
      activeController?.abort();
      activeController = null;
      latestRequestId += 1;
    },
  };
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  return 'name' in error && error.name === 'AbortError';
}

export function formatJobsLoadError(error: unknown): string {
  if (error && typeof error === 'object' && 'status' in error) {
    const status = (error as { status?: unknown }).status;
    if (status === 401 || status === 403) {
      return 'Phiên đăng nhập đã hết hạn hoặc không có quyền truy cập. Vui lòng đăng nhập lại.';
    }
  }
  const errorName =
    error && typeof error === 'object' && 'name' in error
      ? (error as { name?: unknown }).name
      : undefined;
  if (error instanceof TypeError || errorName === 'TypeError') {
    return 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng và thử lại.';
  }
  const errorMessage =
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof (error as { message?: unknown }).message === 'string'
      ? (error as { message: string }).message
      : undefined;
  if (errorMessage?.trim()) {
    return errorMessage;
  }
  return 'Không thể tải danh sách tin tuyển dụng. Vui lòng thử lại sau.';
}
export const jobModerationStatusLabels: Record<string, string> = {
  DRAFT: 'Bản nháp',
  PENDING_REVIEW: 'Chờ duyệt',
  CHANGES_REQUESTED: 'Cần chỉnh sửa',
  PUBLISHED: 'Đang mở',
  PAUSED: 'Tạm dừng',
  CLOSED: 'Đã đóng',
  ARCHIVED: 'Đã lưu trữ',
};

export function recruiterJobStatusActions(job: {
  status: string;
  moderationApprovedAt?: string | null;
  moderationLockedAt?: string | null;
  expiryDate?: string | null;
  hiredCount?: number;
  targetHires?: number;
}): { status: string; label: string }[] {
  if (job.moderationLockedAt) return [];
  const submit = { status: 'PENDING_REVIEW', label: 'Gửi duyệt' };
  const close = { status: 'CLOSED', label: 'Đóng tin' };
  const canReopen = job.moderationApprovedAt
    && (!job.expiryDate || new Date(job.expiryDate).getTime() > Date.now())
    && (job.hiredCount ?? 0) < (job.targetHires ?? 1);
  const reopen = { status: 'PUBLISHED', label: 'Mở lại tin' };
  switch (job.status) {
    case 'DRAFT':
    case 'CHANGES_REQUESTED':
      return [submit];
    case 'PENDING_REVIEW':
      return [{ status: 'DRAFT', label: 'Rút khỏi hàng đợi' }];
    case 'PUBLISHED':
      return [{ status: 'PAUSED', label: 'Tạm dừng nhận hồ sơ' }, close];
    case 'PAUSED':
      return canReopen ? [reopen, close] : [close];
    case 'CLOSED':
      return canReopen ? [reopen] : job.moderationApprovedAt ? [] : [submit];
    default:
      return [];
  }
}
