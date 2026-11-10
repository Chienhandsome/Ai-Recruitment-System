import { ChevronDown } from "lucide-react";
import { findEvidenceProject, groupSkillEvidence } from "./skill-evidence";

const evidenceGroups = [
  { kind: "inferred", label: "AI suy luận · Cần xác minh", style: "border-amber-200 bg-amber-50/60 text-amber-950" },
  { kind: "direct", label: "Có bằng chứng trực tiếp trong hồ sơ", style: "border-blue-200 bg-blue-50/60 text-blue-950" },
  { kind: "declared", label: "Ứng viên tự khai", style: "border-slate-200 bg-white text-slate-900" },
  { kind: "unknown", label: "Chưa rõ nguồn bằng chứng", style: "border-slate-200 bg-slate-50 text-slate-900" },
] as const;

export function SkillEvidencePanel({
  matched,
  evidence,
  requiredSkills,
  projectNames,
  onViewProject,
}: {
  matched: unknown;
  evidence: unknown;
  requiredSkills: readonly string[];
  projectNames: readonly string[];
  onViewProject: (index: number) => void;
}) {
  const { groups, excerpts } = groupSkillEvidence(matched, evidence, requiredSkills);

  return (
    <section aria-label="Nguồn bằng chứng kỹ năng" className="space-y-4">
      <p className="text-sm text-slate-600">
        Nguồn bên dưới cho biết AI đối chiếu kỹ năng từ đâu. Trích dẫn trực tiếp đến từ nội dung hồ sơ.
      </p>
      {evidenceGroups.map(({ kind, label, style }) => groups[kind].length > 0 && (
        <div key={kind} className={`rounded-xl border p-3 sm:p-4 ${style}`}>
          <h5 className="text-sm font-bold">{label} ({groups[kind].length})</h5>
          <ul className="mt-2 divide-y divide-slate-200/80">
            {groups[kind].map(({ name, requirement, sources, notes }) => (
              <li key={name} className="space-y-1 py-2.5 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span className="text-sm font-semibold">{name}</span>
                  {requirement && (
                    <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700">
                      {requirement}
                    </span>
                  )}
                </div>
                {sources.length > 0 && <p className="break-words text-xs text-slate-700">{sources.join(" · ")}</p>}
                {notes.map((note, index) => <p key={index} className="text-xs leading-relaxed text-slate-700">{note}</p>)}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {evidenceGroups.every(({ kind }) => groups[kind].length === 0) && (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
          Chưa có kỹ năng khớp trong kết quả phân tích.
        </p>
      )}
      {excerpts.length > 0 && (
        <div className="space-y-2">
          <h5 className="text-sm font-bold text-slate-900">Trích dẫn và giải thích theo nguồn</h5>
          {excerpts.map(({ source, text, skills }) => {
            const projectIndex = findEvidenceProject(source, projectNames);
            return (
            <details key={JSON.stringify([source, text])} className="group rounded-xl border border-slate-200 bg-white">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 break-words">
                  {source || "Xem đoạn trích"} <span className="font-normal text-slate-600">· {skills.join(", ")}</span>
                </span>
                <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
              </summary>
              <blockquote className="mx-3 mb-3 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-700">
                {text}
              </blockquote>
              {projectIndex >= 0 && (
                <button
                  type="button"
                  onClick={() => onViewProject(projectIndex)}
                  className="mx-3 mb-3 rounded text-sm font-semibold text-blue-700 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  Xem dự án trong hồ sơ
                </button>
              )}
            </details>
            );
          })}
        </div>
      )}
    </section>
  );
}
