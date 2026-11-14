type EvidenceKind = "inferred" | "direct" | "declared" | "unknown";

export function findEvidenceProject(source: string, projectNames: readonly string[]) {
  const projectName = source.match(/^(?:Dự án(?: gián tiếp)?|Suy luận từ dự án):\s*(.+)$/i)?.[1]
    .replace(/(?:\s+\((?:Cần phỏng vấn xác minh|Chuyển giao)\))+$/i, "")
    .trim().toLowerCase();
  if (!projectName) return -1;

  const matches = (name: string) => name.trim().toLowerCase() === projectName;
  const index = projectNames.findIndex(matches);
  return index === projectNames.findLastIndex(matches) ? index : -1;
}

type SkillEvidence = {
  name: string;
  requirement: "Bắt buộc" | "Ưu tiên" | null;
  sources: string[];
  notes: string[];
  excerpts: { source: string; text: string }[];
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function displaySource(source: string) {
  const labels: Record<string, string> = {
    skills_list: "Danh sách kỹ năng trong hồ sơ",
    semantic_embedding: "So khớp ngữ nghĩa",
    transferable_skill: "Kỹ năng chuyển giao",
    Context: "",
  };
  return Object.prototype.hasOwnProperty.call(labels, source) ? labels[source] : source;
}

export function groupSkillEvidence(matched: unknown, evidence: unknown, requiredSkills: readonly string[]) {
  const evidenceBySkill = new Map<string, Record<string, unknown>[]>();
  for (const item of Array.isArray(evidence) ? evidence : []) {
    const entry = record(item);
    const name = text(entry.skillName ?? entry.skill_name).toLowerCase();
    if (!name) continue;
    const entries = evidenceBySkill.get(name) ?? [];
    entries.push(entry);
    evidenceBySkill.set(name, entries);
  }
  const required = new Set(requiredSkills.map((name) => name.trim().toLowerCase()));
  const groups: Record<EvidenceKind, SkillEvidence[]> = {
    inferred: [], direct: [], declared: [], unknown: [],
  };
  const seen = new Set<string>();

  for (const item of Array.isArray(matched) ? matched : []) {
    const skill = record(item);
    const name = text(typeof item === "string" ? item : skill.name);
    const key = name.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const entries = evidenceBySkill.get(key) ?? [];
    const sources = [text(skill.source), ...entries.map((entry) => text(entry.source))].filter(Boolean);
    const excerpts = entries.flatMap((entry) => {
      const quote = text(entry.evidenceText ?? entry.evidence_text);
      return quote ? [{ source: displaySource(text(entry.source)), text: quote }] : [];
    });
    const inferred = skill.requires_interview_verification === true ||
      skill.requiresInterviewVerification === true ||
      skill.is_conditional_pass === true ||
      entries.some((entry) =>
        entry.requires_interview_verification === true || entry.requiresInterviewVerification === true,
      ) ||
      sources.some((source) => /suy luận|gián tiếp|cần.*xác minh|chuyển giao|kỹ năng tương đương|semantic_embedding|transferable_skill/i.test(source)) ||
      excerpts.some(({ text: quote }) => /^\[cần.*xác minh\]/i.test(quote));
    const direct = excerpts.some(({ source }) => /^(kinh nghiệm|dự án):/i.test(source));
    const kind = inferred ? "inferred" : direct ? "direct" : sources.includes("skills_list") ? "declared" : "unknown";
    const years = record(skill.years_gap);
    const transferCredit = typeof skill.transfer_credit === "number" && skill.transfer_credit > 0
      ? `Tỷ lệ chuyển giao kỹ năng: ${Math.round(skill.transfer_credit * 100)}%`
      : "";
    groups[kind].push({
      name,
      requirement: required.has(key) || skill.isMandatory === true
        ? "Bắt buộc"
        : skill.isMandatory === false ? "Ưu tiên" : null,
      sources: [...new Set(sources.map(displaySource).filter(Boolean))],
      notes: [text(skill.transfer_explanation), transferCredit, text(years.penalty_msg || years.bonus_msg)].filter(Boolean),
      excerpts,
    });
  }

  const excerpts = new Map<string, { source: string; text: string; skills: string[] }>();
  for (const skills of Object.values(groups)) {
    for (const skill of skills) {
      for (const quote of skill.excerpts) {
        const key = JSON.stringify([quote.source, quote.text]);
        const existing = excerpts.get(key);
        if (!existing) excerpts.set(key, { ...quote, skills: [skill.name] });
        else if (!existing.skills.includes(skill.name)) existing.skills.push(skill.name);
      }
    }
  }
  return { groups, excerpts: [...excerpts.values()] };
}
