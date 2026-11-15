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