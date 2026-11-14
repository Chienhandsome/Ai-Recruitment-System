import { z } from 'zod';

export const SkillInfoSchema = z.object({
  name: z.string(),
  isMandatory: z.boolean().default(false),
  source: z.string().nullish(),
  transfer_credit: z.number().nullish(),
  requires_interview_verification: z.boolean().nullish(),
});

export const EvidenceSchema = z.object({
  skillName: z.string(),
  evidenceText: z.string(),
  source: z.string().default('Context'),
  requires_interview_verification: z.boolean().nullish(),
});

const ExperienceLevelSchema = z.enum([
  'INTERN',
  'FRESHER',
  'JUNIOR',
  'MIDDLE',
  'SENIOR',
  'LEAD',
  'MANAGER',
  'DIRECTOR',
]);

export const ExperienceAssessmentSchema = z.object({
  candidate_level: ExperienceLevelSchema.nullable().default(null),
  required_level: ExperienceLevelSchema,
  total_experience_years: z.number().min(0),
  duration_score: z.number().min(0).max(100),
  relevance_score: z.number().min(0).max(100),
  level_fit_score: z.number().min(0).max(100).nullable().default(null),
  level_gap: z.number().int().nullable().default(null),
  level_eligible: z.boolean().nullable().default(null),
  level_confidence: z.number().min(0).max(1),
  level_requirement_mode: z.enum(['ADVISORY', 'REQUIRED']),
  recommendation: z.enum([
    'ELIGIBLE',
    'ADVISORY_LEVEL_GAP',
    'NOT_ELIGIBLE_LEVEL',
    'NEEDS_REVIEW',
  ]),
  evidence: z.array(z.string()).default([]),
  reason_codes: z.array(z.string()).default([]),
});

export const PillarScoreBreakdownItemSchema = z.object({
  earned_points: z.number().default(0),
  base_points: z.number().optional(),
  adjustment_points: z.number().optional(),
  max_points: z.number().default(0),
  weight_pct: z.number().default(0),
  normalized_score: z.number().default(0),
});

export const ScoreBreakdownSchema = z.object({
  skills: PillarScoreBreakdownItemSchema,
  experience: PillarScoreBreakdownItemSchema,
  education: PillarScoreBreakdownItemSchema,
  other: PillarScoreBreakdownItemSchema,
});

export const PillarExplanationItemSchema = z.object({
  earned_points: z.number().default(0),
  max_points: z.number().default(0),
  plus_reasons: z.array(z.string()).default([]),
  minus_reasons: z.array(z.string()).default([]),
  summary: z.string().default(''),
});

export const PillarExplanationsSchema = z.object({
  skills: PillarExplanationItemSchema,
  experience: PillarExplanationItemSchema,
  education: PillarExplanationItemSchema,
  other: PillarExplanationItemSchema,
});

export const MandatoryFailureSchema = z.object({
  type: z.string(),
  requirement: z.string(),
  candidateValue: z.string().nullable().optional(),
  status: z.string().default('FAIL'),
  reason: z.string().optional(),
});

export const LlmAdjudicationSchema = z.object({
  project_impact_score: z.number().default(0).optional(),
  borderline_skill_confirmed: z.boolean().default(true).optional(),
  seniority_depth_multiplier: z.number().default(1.0).optional(),
  concise_reasoning: z.string().default('').optional(),
});

export const AiResultSchema = z.object({
  overall_score: z.number().default(0),
  match_level: z
    .enum(['LOW', 'MEDIUM', 'HIGH', 'EXCELLENT', 'GOOD', 'FAIR', 'POOR'])
    .default('LOW'),
  skills_score: z.number().default(0),
  experience_score: z.number().default(0),
  education_score: z.number().default(0),
  other_score: z.number().default(0),
  score_breakdown: ScoreBreakdownSchema.nullable().optional(),
  pillar_explanations: PillarExplanationsSchema.nullable().optional(),
  strengths: z.array(z.string()).default([]),
  gaps: z.array(z.string()).default([]),
  matched_skills: z.array(SkillInfoSchema).default([]),
  missing_skills: z.array(SkillInfoSchema).default([]),
  missing_required_skills: z.array(z.string()).default([]),
  evidence: z.array(EvidenceSchema).default([]),
  confidence_score: z.number().default(1.0),
  evidence_confidence: z.number().default(1.0).optional(),
  domain_compatibility: z.number().min(0).max(1).default(1.0).optional(),
  mandatory_ratio: z.number().min(0).max(1).default(1.0).optional(),
  mandatory_status: z
    .enum(['PASS', 'FAIL', 'CONDITIONAL_PASS', 'UNKNOWN', 'NOT_APPLICABLE'])
    .optional(),
  mandatory_failures: z.array(MandatoryFailureSchema).default([]).optional(),
  base_score: z.number().min(0).max(100).default(0).optional(),
  raw_competency_score: z.number().min(0).max(100).nullable().optional(),
  mandatory_score_cap: z.number().min(0).max(100).nullable().optional(),
  mandatory_score_floor: z.number().min(0).max(100).nullable().optional(),
  score_adjustment: z.number().default(0).optional(),
  experience_waiver_applied: z.boolean().nullable().optional(),
  missing_data_fields: z.array(z.string()).default([]).optional(),
  temporal_recency_score: z.number().default(1.0).optional(),
  late_interaction_score: z.number().nullable().optional(),
  late_interaction_alignments: z.array(z.record(z.string(), z.any())).default([]).optional(),
  inflation_flags: z.array(z.string()).default([]).optional(),
  inflation_flag_details: z.array(z.record(z.string(), z.any())).default([]).optional(),
  career_velocity: z.record(z.string(), z.any()).nullable().optional(),
  summary: z.string().default(''),
  experience_assessment: ExperienceAssessmentSchema.nullable().optional(),
  llm_reasoning: z.string().nullable().optional(),
  llm_adjudication: LlmAdjudicationSchema.nullable().optional(),
});

export type AiResultDto = z.infer<typeof AiResultSchema>;
