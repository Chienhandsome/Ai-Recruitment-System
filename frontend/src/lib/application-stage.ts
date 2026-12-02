import type { ApplicationStage } from "@/lib/recruiter-api";

export const applicationStageLabels: Record<ApplicationStage, string> = {
  RECEIVED: "Đã tiếp nhận",
  SCREENING: "Đang xem xét",
  SHORTLISTED: "Đã qua vòng hồ sơ",
  INTERVIEW_SCHEDULED: "Đã lên lịch phỏng vấn",
  INTERVIEWED: "Đã phỏng vấn",
  OFFERED: "Đã gửi đề nghị",
  HIRED: "Đã tuyển dụng",
  REJECTED: "Chưa phù hợp",
  WITHDRAWN: "Đã rút hồ sơ",
};

const forwardOrder: ApplicationStage[] = [
  "RECEIVED",
  "SCREENING",
  "SHORTLISTED",
  "INTERVIEW_SCHEDULED",
  "INTERVIEWED",
  "OFFERED",
  "HIRED",
];

/**
 * What a stage button does to the application, seen from the current stage:
 * - primary: the next step forward
 * - reject: turn the candidate down
 * - reopen: take a rejected application back into review
 * - back: send it back to an earlier step (rarely wanted)
 */
export type StageActionKind = "primary" | "reject" | "reopen" | "back";

export function getStageActionKind(
  current: ApplicationStage,
  target: ApplicationStage,
): StageActionKind {
  if (target === "REJECTED") return "reject";
  if (current === "REJECTED") return "reopen";
  const from = forwardOrder.indexOf(current);
  const to = forwardOrder.indexOf(target);
  if (from !== -1 && to !== -1 && to < from) return "back";
  return "primary";
}

/** Button text: a verb for the action, not the name of the target stage. */
export function getStageActionLabel(
  current: ApplicationStage,
  target: ApplicationStage,
): string {
  switch (getStageActionKind(current, target)) {
    case "reject":
      return "Từ chối";
    case "reopen":
      return "Mở lại hồ sơ";
    case "back":
      return target === "SCREENING"
        ? "Đưa về vòng xem xét"
        : `Đưa về “${applicationStageLabels[target]}”`;
    default:
      if (target === "SHORTLISTED") return "Duyệt qua vòng hồ sơ";
      if (target === "SCREENING") return "Bắt đầu xem xét";
      return applicationStageLabels[target];
  }
}

/** Question asked in the confirmation dialog. */
export function getStageActionTitle(
  current: ApplicationStage,
  target: ApplicationStage,
  candidateName?: string | null,
): string {
  const who = candidateName || "ứng viên";
  switch (getStageActionKind(current, target)) {
    case "reject":
      return `Từ chối hồ sơ của ${who}?`;
    case "reopen":
      return `Mở lại hồ sơ của ${who}?`;
    case "back":
      return `Đưa hồ sơ của ${who} về “${applicationStageLabels[target]}”?`;
    default:
      if (target === "SHORTLISTED") return `Duyệt ${who} qua vòng hồ sơ?`;
      return `Chuyển hồ sơ của ${who} sang “${applicationStageLabels[target]}”?`;
  }
}

export const applicationStageStyles: Record<ApplicationStage, string> = {
  RECEIVED: "border-slate-200 bg-slate-100 text-slate-700",
  SCREENING: "border-blue-200 bg-blue-50 text-blue-700",
  SHORTLISTED: "border-emerald-200 bg-emerald-50 text-emerald-700",
  INTERVIEW_SCHEDULED: "border-violet-200 bg-violet-50 text-violet-700",
  INTERVIEWED: "border-indigo-200 bg-indigo-50 text-indigo-700",
  OFFERED: "border-amber-200 bg-amber-50 text-amber-700",
  HIRED: "border-emerald-300 bg-emerald-100 text-emerald-800",
  REJECTED: "border-rose-200 bg-rose-50 text-rose-700",
  WITHDRAWN: "border-slate-300 bg-slate-100 text-slate-600",
};
