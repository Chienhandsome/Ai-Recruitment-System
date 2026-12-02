import type { ResumeStatusResponse } from './candidate-api';

export const RESUME_POLL_INTERVAL_MS = 3000;
export const RESUME_PARSING_TIMEOUT_MS = 10 * 60 * 1000;
export const MAX_CONSECUTIVE_POLL_FAILURES = 3;

export type UploadedCvPhase =
  | 'idle'
  | 'uploading'
  | 'processing'
  | 'parsed'
  | 'failed';

export interface UploadedCvState {
  phase: UploadedCvPhase;
  resumeId: string | null;
  fileName: string | null;
  errorMessage: string | null;
}

export const INITIAL_UPLOADED_CV_STATE: UploadedCvState = {
  phase: 'idle',
  resumeId: null,
  fileName: null,
  errorMessage: null,
};

export type ExistingResumeItem = Pick<
  ResumeStatusResponse,
  'id' | 'parsingStatus'
>;

export function mapResumeStatusToUploadedCvState(
  status: Pick<
    ResumeStatusResponse,
    'id' | 'originalFileName' | 'parsingStatus' | 'parsingErrorMessage'
  >,
  fallbackFileName: string,
): UploadedCvState {
  const fileName = status.originalFileName || fallbackFileName;

  switch (status.parsingStatus) {
    case 'PARSED':
      return {
        phase: 'parsed',
        resumeId: status.id,
        fileName,
        errorMessage: null,
      };
    case 'FAILED':
      return {
        phase: 'failed',
        resumeId: status.id,
        fileName,
        errorMessage:
          status.parsingErrorMessage ||
          'Phân tích CV thất bại. Vui lòng thử tải lại CV khác.',
      };
    case 'SUPERSEDED':
      return {
        phase: 'failed',
        resumeId: status.id,
        fileName,
        errorMessage: 'CV này đã được thay thế bởi một CV mới hơn.',
      };
    case 'PENDING':
    case 'PROCESSING':
    default:
      return {
        phase: 'processing',
        resumeId: status.id,
        fileName,
        errorMessage: null,
      };
  }
}

export function getEffectiveResumeId(params: {
  uploadedCv: UploadedCvState;
  existingResumes: ExistingResumeItem[];
  selectedResumeId: string | null;
}): string | null {
  const { uploadedCv, existingResumes, selectedResumeId } = params;

  if (uploadedCv.phase !== 'idle') {
    return uploadedCv.phase === 'parsed' ? uploadedCv.resumeId : null;
  }

  if (!selectedResumeId) {
    return null;
  }

  const matched = existingResumes.find(
    (resume) =>
      resume.id === selectedResumeId && resume.parsingStatus === 'PARSED',
  );
  return matched ? matched.id : null;
}

export function canSubmitApplication(params: {
  token: string | null;
  loadingProfile: boolean;
  isSubmitting: boolean;
  uploadedCv: UploadedCvState;
  existingResumes: ExistingResumeItem[];
  selectedResumeId: string | null;
}): boolean {
  const {
    token,
    loadingProfile,
    isSubmitting,
    uploadedCv,
    existingResumes,
    selectedResumeId,
  } = params;

  if (!token || loadingProfile || isSubmitting) {
    return false;
  }

  // The candidate applies with their profile; a CV is optional. Only a CV
  // upload that is still running or has failed blocks the submit.
  if (uploadedCv.phase !== 'idle') {
    return uploadedCv.phase === 'parsed';
  }

  // A CV picked from the list must be one that finished processing.
  if (selectedResumeId) {
    return (
      getEffectiveResumeId({
        uploadedCv,
        existingResumes,
        selectedResumeId,
      }) !== null
    );
  }

  return true;
}

export function getApplySubmitDisabledReason(params: {
  loadingProfile: boolean;
  isSubmitting: boolean;
  uploadedCv: UploadedCvState;
  existingResumes: ExistingResumeItem[];
  selectedResumeId: string | null;
}): string | null {
  const {
    loadingProfile,
    isSubmitting,
    uploadedCv,
    existingResumes,
    selectedResumeId,
  } = params;

  if (loadingProfile || isSubmitting) {
    return null;
  }

  if (uploadedCv.phase === 'uploading') {
    return 'Đang tải CV lên hệ thống...';
  }
  if (uploadedCv.phase === 'processing') {
    return 'Đang phân tích CV bằng AI. Vui lòng đợi hoàn tất trước khi ứng tuyển.';
  }
  if (uploadedCv.phase === 'failed') {
    return 'CV tải lên chưa thể sử dụng. Vui lòng thử lại, chọn CV khác hoặc bỏ file để nộp bằng hồ sơ.';
  }
  if (
    uploadedCv.phase === 'idle' &&
    selectedResumeId &&
    getEffectiveResumeId({
      uploadedCv,
      existingResumes,
      selectedResumeId,
    }) === null
  ) {
    return 'CV đã chọn chưa phân tích xong. Vui lòng chọn CV khác.';
  }

  return null;
}

export interface ResumePollerTimers {
  setTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (id: ReturnType<typeof setTimeout>) => void;
  now: () => number;
}

export interface StartResumePollingOptions {
  resumeId: string;
  fileName: string;
  fetchStatus: (resumeId: string) => Promise<ResumeStatusResponse>;
  onStateChange: (nextState: UploadedCvState) => void;
  onParsed?: (status: ResumeStatusResponse) => void;
  onFailed?: (message: string, status?: ResumeStatusResponse) => void;
  pollIntervalMs?: number;
  maxTimeoutMs?: number;
  maxConsecutiveFailures?: number;
}

export interface ResumeStatusPoller {
  start: (options: StartResumePollingOptions) => number;
  cancel: () => void;
  bumpGeneration: () => number;
  getGeneration: () => number;
  hasActiveTimer: () => boolean;
}

export function createResumeStatusPoller(
  timers: ResumePollerTimers = {
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (id) => globalThis.clearTimeout(id),
    now: () => Date.now(),
  },
): ResumeStatusPoller {
  let generation = 0;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    generation += 1;
    if (timerId !== null) {
      timers.clearTimeout(timerId);
      timerId = null;
    }
  };

  const bumpGeneration = () => {
    cancel();
    return generation;
  };

  const start = (options: StartResumePollingOptions) => {
    cancel();
    const myGen = generation;
    const startedAt = timers.now();
    let consecutiveFailures = 0;

    const pollIntervalMs = options.pollIntervalMs ?? RESUME_POLL_INTERVAL_MS;
    const maxTimeoutMs = options.maxTimeoutMs ?? RESUME_PARSING_TIMEOUT_MS;
    const maxFailures =
      options.maxConsecutiveFailures ?? MAX_CONSECUTIVE_POLL_FAILURES;

    const scheduleNext = () => {
      if (myGen !== generation) return;
      timerId = timers.setTimeout(() => {
        void tick();
      }, pollIntervalMs);
    };

    const tick = async () => {
      timerId = null;
      if (myGen !== generation) return;

      if (timers.now() - startedAt >= maxTimeoutMs) {
        cancel();
        const timeoutMsg =
          'Quá thời gian chờ AI phân tích CV (10 phút). Vui lòng thử lại sau.';
        options.onStateChange({
          phase: 'failed',
          resumeId: options.resumeId,
          fileName: options.fileName,
          errorMessage: timeoutMsg,
        });
        options.onFailed?.(timeoutMsg);
        return;
      }

      try {
        const status = await options.fetchStatus(options.resumeId);
        if (myGen !== generation) return;

        consecutiveFailures = 0;
        const mapped = mapResumeStatusToUploadedCvState(
          status,
          options.fileName,
        );
        options.onStateChange(mapped);

        if (mapped.phase === 'parsed') {
          cancel();
          options.onParsed?.(status);
          return;
        }

        if (mapped.phase === 'failed') {
          cancel();
          options.onFailed?.(
            mapped.errorMessage || 'Phân tích CV thất bại.',
            status,
          );
          return;
        }

        scheduleNext();
      } catch (err) {
        if (myGen !== generation) return;

        consecutiveFailures += 1;
        if (consecutiveFailures >= maxFailures) {
          cancel();
          const errorMsg =
            err instanceof Error && err.message
              ? err.message
              : 'Không thể nhận trạng thái phân tích CV. Vui lòng thử lại.';
          options.onStateChange({
            phase: 'failed',
            resumeId: options.resumeId,
            fileName: options.fileName,
            errorMessage: errorMsg,
          });
          options.onFailed?.(errorMsg);
          return;
        }

        scheduleNext();
      }
    };

    scheduleNext();
    return myGen;
  };

  return {
    start,
    cancel,
    bumpGeneration,
    getGeneration: () => generation,
    hasActiveTimer: () => timerId !== null,
  };
}
