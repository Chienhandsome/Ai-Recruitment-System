import { PendingAuthIntent, AuthIntentAction } from '@/types/auth-intent';
import type { AuthenticatedUserProfile } from '@/types/auth';
import { dashboardPathForRoles } from '@/lib/auth-api';
import { toast } from 'sonner';

export const INTENT_STORAGE_KEY = 'smartrecruit_pending_intent';
export const INTENT_TTL_MS = 30 * 60 * 1000; // 30 minutes

export type IntentCheckResult =
  | { status: 'VALID'; intent: PendingAuthIntent }
  | { status: 'EXPIRED'; expiredIntent: PendingAuthIntent }
  | { status: 'NONE' };

export function setAuthIntent(intent: Omit<PendingAuthIntent, 'createdAt' | 'targetRole'>): void {
  if (typeof window === 'undefined') return;
  const fullIntent: PendingAuthIntent = {
    ...intent,
    createdAt: Date.now(),
    targetRole: 'CANDIDATE',
  };
  try {
    window.sessionStorage.setItem(INTENT_STORAGE_KEY, JSON.stringify(fullIntent));
  } catch (e) {
    console.error('[auth-intent] Failed to save intent to sessionStorage:', e);
  }
}

export function getAuthIntent(): PendingAuthIntent | null {
  const result = inspectAuthIntent();
  return result.status === 'VALID' ? result.intent : null;
}

export function clearAuthIntent(): void {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(INTENT_STORAGE_KEY);
    } catch (e) {
      console.error('[auth-intent] Failed to clear intent:', e);
    }
  }
}

export function inspectAuthIntent(): IntentCheckResult {
  if (typeof window === 'undefined') return { status: 'NONE' };

  try {
    const raw = window.sessionStorage.getItem(INTENT_STORAGE_KEY);
    if (!raw) return { status: 'NONE' };

    const intent = JSON.parse(raw) as PendingAuthIntent;
    const isExpired = Date.now() - intent.createdAt > INTENT_TTL_MS;

    if (isExpired) {
      window.sessionStorage.removeItem(INTENT_STORAGE_KEY);
      return { status: 'EXPIRED', expiredIntent: intent };
    }

    return { status: 'VALID', intent };
  } catch {
    clearAuthIntent();
    return { status: 'NONE' };
  }
}

export interface IntentResumeActions {
  openApplyModal?: (jobId: string) => void;
  saveJob?: (jobId: string) => Promise<void>;
  openAiMatchModal?: (jobId: string) => void;
}

export async function handleResumeIntent(
  intent: PendingAuthIntent,
  profile: AuthenticatedUserProfile,
  currentJobId?: string,
  router?: { replace: (url: string) => void },
  actions?: IntentResumeActions,
): Promise<boolean> {
  // BƯỚC 1: ROLE COLLISION GUARD (CH-01)
  if (!profile.roles.includes('CANDIDATE')) {
    clearAuthIntent();
    toast.error(
      'Tài khoản của bạn là Nhà tuyển dụng / Quản trị viên, không thể thực hiện thao tác ứng tuyển của ứng viên.',
      { duration: 5000 }
    );
    if (router) {
      const dest = dashboardPathForRoles(profile.roles);
      router.replace(dest);
    }
    return false;
  }

  // BƯỚC 2: CONTEXT GUARD - Bảo vệ ô nhiễm ngữ cảnh giữa các tab/vị trí khác nhau (CH-02)
  if (intent.jobId && currentJobId && intent.jobId !== currentJobId) {
    clearAuthIntent();
    toast.info(
      `Ý định trước đó dành cho vị trí "${intent.jobTitle}", nhưng bạn đang xem vị trí khác.`,
      { duration: 5000 }
    );
    return false;
  }

  // BƯỚC 3: DISPATCH ACTION
  switch (intent.action) {
    case 'APPLY_JOB':
      if (actions?.openApplyModal) {
        actions.openApplyModal(intent.jobId);
        clearAuthIntent();
        return true;
      }
      break;

    case 'SAVE_JOB':
      if (actions?.saveJob) {
        try {
          await actions.saveJob(intent.jobId);
          clearAuthIntent();
          toast.success(`Đã lưu công việc "${intent.jobTitle}" vào danh sách quan tâm!`);
          return true;
        } catch (error) {
          toast.error('Không thể lưu việc làm do lỗi kết nối mạng.', {
            action: {
              label: 'Thử lại ngay',
              onClick: () => handleResumeIntent(intent, profile, currentJobId, router, actions),
            },
            duration: 8000,
          });
          return false;
        }
      }
      break;

    case 'AI_CV_MATCH':
      if (actions?.openAiMatchModal) {
        actions.openAiMatchModal(intent.jobId);
        clearAuthIntent();
        return true;
      }
      break;

    default:
      clearAuthIntent();
      break;
  }

  return false;
}
