from typing import Any, Dict, List, Literal, Optional

# pyrefly: ignore [missing-import]
from pydantic import BaseModel, Field


# --- Candidate Schemas ---


class ProfileDetail(BaseModel):
    id: Optional[str] = None
    candidate_user_id: Optional[str] = None
    desired_title: Optional[str] = None
    professional_summary: Optional[str] = None
    github_url: Optional[str] = None
    linkedin_url: Optional[str] = None
    portfolio_url: Optional[str] = None
    address: Optional[str] = None
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class WorkExperience(BaseModel):
    id: Optional[str] = None
    candidate_profile_id: Optional[str] = None
    company_name: Optional[str] = None
    position_title: str
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    is_current: bool = False
    description: Optional[str] = None
    achievements: Optional[str] = None


class Education(BaseModel):
    id: Optional[str] = None
    candidate_profile_id: Optional[str] = None
    school_name: Optional[str] = None
    major: Optional[str] = None
    degree: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    description: Optional[str] = None
    gpa: Optional[float] = None
    gpa_scale: Optional[float] = None
    academic_honors: Optional[str] = None
    source_text: Optional[str] = None


class CandidateProject(BaseModel):
    id: Optional[str] = None
    candidate_profile_id: Optional[str] = None
    project_name: Optional[str] = None
    project_role: Optional[str] = None
    description: Optional[str] = None
    technologies: List[str] = Field(default_factory=list)
    project_url: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None


class CandidateCertificate(BaseModel):
    certificate_name: str
    issuing_organization: Optional[str] = None
    issue_date: Optional[str] = None
    expiry_date: Optional[str] = None
    credential_url: Optional[str] = None


class CandidateSkill(BaseModel):
    candidate_profile_id: Optional[str] = None
    skill_id: Optional[str] = None
    normalized_name: Optional[str] = None
    proficiency_level: Optional[str] = None  # BEGINNER, INTERMEDIATE, ADVANCED, EXPERT
    is_primary: bool = False
    skill_name: str


class CandidateLanguage(BaseModel):
    language: str
    proficiency: Optional[str] = None


class CandidateProfilePayload(BaseModel):
    profile: Optional[ProfileDetail] = None
    work_experiences: List[WorkExperience] = Field(default_factory=list)
    educations: List[Education] = Field(default_factory=list)
    projects: List[CandidateProject] = Field(default_factory=list)
    certificates: List[CandidateCertificate] = Field(default_factory=list)
    skills: List[CandidateSkill] = Field(default_factory=list)
    languages: List[CandidateLanguage] = Field(default_factory=list)


# --- Job Schemas ---


class JobRequiredSkill(BaseModel):
    job_id: Optional[str] = None
    skill_id: Optional[str] = None
    normalized_name: Optional[str] = None
    is_mandatory: bool = True
    minimum_level: Optional[str] = (
        "BEGINNER"  # BEGINNER, INTERMEDIATE, ADVANCED, EXPERT
    )
    minimum_years: float = 0.0
    skill_name: str


class JobRequiredCertificate(BaseModel):
    certificate_name: str
    is_mandatory: bool = True


class JobRequiredLanguage(BaseModel):
    language: str
    proficiency: Optional[str] = None
    is_mandatory: bool = False


class JobWeightsConfig(BaseModel):
    skills: float = 40.0
    experience: float = 30.0
    education: float = 15.0
    other: float = 15.0


class JobPayload(BaseModel):
    id: Optional[str] = None
    hr_user_id: Optional[str] = None
    title: str
    employment_type: Optional[str] = None
    work_mode: Optional[str] = None
    salary_min: Optional[float] = None
    salary_max: Optional[float] = None
    location: Optional[str] = None
    required_experience_years: float = 0.0
    experience_level: Optional[
        Literal[
            "INTERN",
            "FRESHER",
            "JUNIOR",
            "MIDDLE",
            "SENIOR",
            "LEAD",
            "MANAGER",
            "DIRECTOR",
        ]
    ] = None
    level_requirement_mode: Literal["ADVISORY", "REQUIRED"] = "ADVISORY"
    reject_on_missing_mandatory: bool = True
    allow_experience_waiver: Optional[bool] = None
    category_name: Optional[str] = None
    evaluation_date: Optional[str] = None
    description: Optional[str] = None
    requirements: Optional[str] = None
    benefits: Optional[str] = None
    ai_weights_config: Optional[JobWeightsConfig] = None
    status: Optional[str] = None
    published_at: Optional[str] = None
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
    closed_at: Optional[str] = None
    required_skills: List[JobRequiredSkill] = Field(default_factory=list)
    required_certificates: List[JobRequiredCertificate] = Field(default_factory=list)
    required_languages: List[JobRequiredLanguage] = Field(default_factory=list)


# --- Request Payload ---


class EvaluationRequest(BaseModel):
    application_id: str
    schema_version: int = 1
    evaluation_date: Optional[str] = None
    candidate_profile: CandidateProfilePayload
    job: JobPayload
    weights: Optional[JobWeightsConfig] = None


# --- Response Payload ---


class SkillInfo(BaseModel):
    name: str
    isMandatory: Optional[bool] = False
    source: Optional[str] = None
    transfer_credit: Optional[float] = None
    requires_interview_verification: Optional[bool] = False


class EvidenceInfo(BaseModel):
    skillName: str
    evidenceText: str
    source: Optional[str] = "Context"
    requires_interview_verification: Optional[bool] = False


class ExperienceLevelAssessment(BaseModel):
    candidate_level: Optional[str] = None
    required_level: str
    total_experience_years: float
    duration_score: float
    relevance_score: float
    level_fit_score: Optional[float] = None
    level_gap: Optional[int] = None
    level_eligible: Optional[bool] = None
    level_confidence: float
    level_requirement_mode: Literal["ADVISORY", "REQUIRED"] = "ADVISORY"
    recommendation: Literal[
        "ELIGIBLE",
        "ADVISORY_LEVEL_GAP",
        "NOT_ELIGIBLE_LEVEL",
        "NEEDS_REVIEW",
    ]
    evidence: List[str] = Field(default_factory=list)
    reason_codes: List[str] = Field(default_factory=list)


class PillarScoreBreakdownItem(BaseModel):
    earned_points: float
    base_points: Optional[float] = None
    adjustment_points: Optional[float] = None
    max_points: float
    weight_pct: float
    normalized_score: float


class ScoreBreakdown(BaseModel):
    skills: PillarScoreBreakdownItem
    experience: PillarScoreBreakdownItem
    education: PillarScoreBreakdownItem
    other: PillarScoreBreakdownItem


class PillarExplanationItem(BaseModel):
    earned_points: float
    max_points: float
    plus_reasons: List[str] = Field(default_factory=list)
    minus_reasons: List[str] = Field(default_factory=list)
    summary: str = ""


class PillarExplanations(BaseModel):
    skills: PillarExplanationItem
    experience: PillarExplanationItem
    education: PillarExplanationItem
    other: PillarExplanationItem


class EvaluationResponse(BaseModel):
    overall_score: float
    match_level: str  # HIGH, MEDIUM, LOW
    skills_score: float
    experience_score: float
    education_score: float
    other_score: float
    mandatory_status: str = "PASS"  # PASS, CONDITIONAL_PASS, FAIL, UNKNOWN, NOT_APPLICABLE
    mandatory_failures: List[Dict[str, Any]] = Field(default_factory=list)
    score_breakdown: Optional[ScoreBreakdown] = None
    pillar_explanations: Optional[PillarExplanations] = None
    strengths: List[str] = Field(default_factory=list)
    gaps: List[str] = Field(default_factory=list)
    matched_skills: List[SkillInfo] = Field(default_factory=list)
    missing_skills: List[SkillInfo] = Field(default_factory=list)
    missing_required_skills: List[str] = Field(default_factory=list)
    evidence: List[EvidenceInfo] = Field(default_factory=list)
    confidence_score: float = 1.0
    evidence_confidence: float = 1.0
    domain_compatibility: float = 1.0
    mandatory_ratio: float = 1.0
    base_score: float = 0.0
    raw_competency_score: Optional[float] = None
    mandatory_score_cap: Optional[float] = None
    mandatory_score_floor: Optional[float] = None
    score_adjustment: float = 0.0
    experience_waiver_applied: Optional[bool] = None
    missing_data_fields: List[str] = Field(default_factory=list)
    temporal_recency_score: Optional[float] = 1.0
    late_interaction_score: Optional[float] = None
    late_interaction_alignments: List[Dict[str, Any]] = Field(default_factory=list)
    inflation_flags: List[str] = Field(default_factory=list)
    inflation_flag_details: List[Dict[str, Any]] = Field(default_factory=list)
    career_velocity: Optional[Dict[str, Any]] = None
    summary: str
    experience_assessment: Optional[ExperienceLevelAssessment] = None
    llm_reasoning: Optional[str] = None
    llm_adjudication: Optional[Dict[str, Any]] = None

