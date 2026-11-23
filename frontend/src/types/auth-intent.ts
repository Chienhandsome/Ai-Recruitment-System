export type AuthIntentAction =
  | 'APPLY_JOB'
  | 'SAVE_JOB'
  | 'SUBSCRIBE_JOB_ALERT'
  | 'AI_CV_MATCH';

export interface PendingAuthIntent {
  action: AuthIntentAction;
  jobId: string;
  jobTitle: string;
  companyName: string;
  returnUrl: string;
  createdAt: number;
  targetRole: 'CANDIDATE';
  tabId?: string;
  payload?: Record<string, unknown>;
}
