import { ChevronDown, Sparkles } from "lucide-react";
import { findEvidenceProject } from "./skill-evidence";

function readNotes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.flatMap((note) =>
    typeof note === "string" && note.trim() ? [note.trim()] : [],
  ))];
}

export function AiReviewSummary({
  summary,
  strengths,
  gaps,
  projectNames,
  onViewProject,
}: {
  summary: unknown;
  strengths: unknown;
  gaps: unknown;
  projectNames: readonly string[];
  onViewProject: (index: number) => void;
}) {
  const fullSummary = typeof summary === "string" ? summary.trim() : "";
  const verificationBySource = new Map<string, Set<string>>();
  const otherGaps: string[] = [];
  const relevantStrengths: string[] = [];

  for (const gap of readNotes(gaps)) {
    const match = gap.match(/^Lưu ý phỏng vấn: Kỹ năng '(.+?)' ghi nhận qua ngữ cảnh gián tiếp\/bên thứ ba \((.+)\) -> Cần phỏng vấn xác minh năng lực thực chiến độc lập\.$/);
    if (match) {
      const [, skill, source] = match;
      const skills = verificationBySource.get(source) ?? new Set<string>();
      skills.add(skill);
      verificationBySource.set(source, skills);
    } else {
      otherGaps.push(gap);
    }
  }

  for (const strength of readNotes(strengths)) {
    const match = strength.match(/^Kỹ năng '(.+?)' ghi nhận qua ngữ cảnh gián tiếp \((.+)\)\.$/);
    if (match) {
      const [, skill, source] = match;
      const skills = verificationBySource.get(source) ?? new Set<string>();
      skills.add(skill);
      verificationBySource.set(source, skills);
    } else {
      relevantStrengths.push(strength);
    }
  }

  return (
    <section className="@container space-y-4 border-t border-slate-200 pt-5" aria-label="Nhận xét của AI">
      <div className="space-y-2">
        <h4 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <Sparkles aria-hidden="true" className="size-4 text-blue-700" />
          Nhận xét của AI
        </h4>
        {fullSummary && (
          <details className="group rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
            <summary className="cursor-pointer list-none rounded focus-visible:outline-2 focus-visible:outline-blue-600 [&::-webkit-details-marker]:hidden">
              <span className="line-clamp-3 whitespace-pre-line break-words text-sm leading-relaxed text-slate-700 group-open:hidden">
                {fullSummary}
              </span>
              <span className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-blue-700">
                <span className="group-open:hidden">Đọc nhận xét đầy đủ</span>
                <span className="hidden group-open:inline">Thu gọn nhận xét</span>
                <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
              </span>
            </summary>
            <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-slate-700">{fullSummary}</p>
          </details>
        )}
      </div>
      <div className="grid items-start gap-3 @2xl:grid-cols-[3fr_2fr]">
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 @2xl:col-start-2 @2xl:row-start-1">
          <h5 className="inline-flex rounded-md bg-amber-50 px-2 py-1 text-sm font-semibold text-amber-900">
            Cần xác minh
          </h5>
          {verificationBySource.size > 0 || otherGaps.length > 0 ? (
            <ul className="mt-2 divide-y divide-slate-100 text-sm leading-relaxed text-slate-700">
              {[...verificationBySource].map(([source, skills]) => {
                const index = findEvidenceProject(source, projectNames);
                return (
                  <li key={source} className="space-y-1 break-words py-2">
                    <p className="font-semibold text-slate-900">{[...skills].join(", ")}</p>
                    <p className="text-xs text-slate-600">{source}</p>
                    {index >= 0 && (
                      <button type="button" onClick={() => onViewProject(index)}
                        className="rounded text-xs font-semibold text-blue-700 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-600">
                        Xem dự án {projectNames[index]}
                      </button>
                    )}
                  </li>
                );
              })}
              {otherGaps.map((gap) => <li key={gap} className="break-words py-2">{gap}</li>)}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-600">AI chưa ghi nhận mục cần xác minh.</p>
          )}
        </div>
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 @2xl:col-start-1 @2xl:row-start-1">
          <h5 className="inline-flex rounded-md bg-emerald-50 px-2 py-1 text-sm font-semibold text-emerald-900">
            Điểm phù hợp
          </h5>
          {relevantStrengths.length > 0 ? (
            <ul className="mt-2 divide-y divide-slate-100 text-sm leading-relaxed text-slate-700">
              {relevantStrengths.map((strength) => <li key={strength} className="break-words py-2">{strength}</li>)}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-slate-600">AI chưa ghi nhận điểm phù hợp nổi bật.</p>
          )}
        </div>
      </div>
    </section>
  );
}
