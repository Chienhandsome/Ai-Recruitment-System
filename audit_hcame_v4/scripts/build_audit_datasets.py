"""
Deterministic Multi-Industry Benchmark & Independent Ground-Truth Builder for H-CAME V4 Audit.

Builds:
  1. Track 1A (real_public_benchmark.json): 1,200 Real CVs (Kaggle Resume.csv parsed from
     structured HTML) x 300 Real JDs (HuggingFace real_jobs.csv) = 5,400 CV-JD pairs across
     12 verified industries, >=3 job families/industry, and >=3 seniority tiers, with disjoint
     CV/JD/Job-Family holdouts and a Non-Circular Independent Rubric Oracle.
  2. Track 1B (independent_test_structured.json): All 380 pairs from
     D:/DATN/DuLieuDataSet/data/benchmark/independent_test.csv mapped to EvaluationRequest with
     preserved external Gemini-validated relevance_level (0..3) and validator_score.
  3. Dataset summary & zero-leakage manifest (dataset_manifest.json).

NOTE: Zero LLM fabrication is used. Zero files outside audit_hcame_v4/ are modified.
"""

from __future__ import annotations

import collections
import csv
import datetime as dt
import hashlib
import html as html_lib
import json
import math
import os
import random
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

ROOT_DIR = Path(__file__).resolve().parents[2]
AUDIT_DIR = ROOT_DIR / "audit_hcame_v4"
DATASET_DIR = AUDIT_DIR / "datasets"
EVAL_DATE = "2026-11-13T00:00:00Z"
EVAL_YEAR = 2026
EVAL_MONTH = 11

RESUME_CSV = Path(r"D:\DATN\DuLieuDataSet\Resume.csv")
REAL_JOBS_CSV = Path(r"D:\DATN\DuLieuDataSet\data\processed\real_jobs.csv")
INDEPENDENT_TEST_CSV = Path(r"D:\DATN\DuLieuDataSet\data\benchmark\independent_test.csv")
MULTIDOMAIN_15K_JSONL = Path(r"D:\DATN\DuLieuDataSet\data\multidomain_15k_dataset.jsonl")

INDUSTRIES = [
    "IT & Software",
    "Marketing & Digital Media",
    "Sales & Business Development",
    "Accounting & Auditing",
    "Finance & Banking",
    "Human Resources",
    "Healthcare",
    "Engineering & Construction",
    "Hospitality & Culinary",
    "Design & Creative",
    "Education & Training",
    "Logistics & Aviation",
]

# Balanced O*NET-inspired multi-industry skill lexicon (deliberately balanced across all 12 industries
# so non-IT industries are not starved during real-JD parsing or oracle scoring).
BALANCED_SKILL_LEXICON: Dict[str, List[str]] = {
    "IT & Software": [
        "Python", "Java", "JavaScript", "TypeScript", "C#", "C++", "PHP", "Ruby", "Golang",
        "SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "Oracle", "SQL Server",
        "React", "Angular", "Vue.js", "Node.js", "Spring Boot", ".NET", "Django", "Flask",
        "HTML", "CSS", "REST API", "GraphQL", "Microservices",
        "Docker", "Kubernetes", "AWS", "Azure", "GCP", "Linux", "Git", "CI/CD", "Jenkins",
        "Automated Testing", "Unit Testing", "Selenium", "Agile", "Scrum", "Cybersecurity",
        "Data Analysis", "Machine Learning", "ETL", "Tableau", "Power BI",
    ],
    "Marketing & Digital Media": [
        "Digital Marketing", "SEO", "SEM", "PPC", "Google Ads", "Facebook Ads", "Meta Ads",
        "Google Analytics", "Content Marketing", "Copywriting", "Social Media", "Email Marketing",
        "Public Relations", "Media Relations", "Brand Management", "Market Research",
        "Campaign Management", "CRM", "HubSpot", "WordPress", "HTML", "CSS",
        "Performance Marketing", "A/B Testing", "Lead Generation", "Event Management",
        "Press Releases", "Communications", "Editorial", "Blogging", "Video Production",
    ],
    "Sales & Business Development": [
        "B2B Sales", "B2C Sales", "Account Management", "Business Development", "Lead Generation",
        "Cold Calling", "Negotiation", "Pipeline Management", "Salesforce", "CRM",
        "Customer Relationship Management", "Sales Closing", "Prospecting", "Territory Management",
        "Account Executive", "Revenue Growth", "Sales Strategy", "Contract Negotiation",
        "Client Retention", "Forecasting", "Upselling", "Cross-selling", "Merchandising",
        "Retail Sales", "Inside Sales", "Consultative Selling", "Microsoft Excel",
    ],
    "Accounting & Auditing": [
        "General Ledger", "Accounts Payable", "Accounts Receivable", "Bank Reconciliation",
        "Financial Reporting", "Financial Statements", "GAAP", "IFRS", "Tax Accounting",
        "Tax Preparation", "Payroll", "Auditing", "Internal Controls", "SOX", "QuickBooks",
        "SAP", "Oracle", "NetSuite", "Microsoft Excel", "Pivot Tables", "Budgeting",
        "Cost Accounting", "Month-End Close", "Fixed Assets", "Journal Entries", "CPA",
        "Variance Analysis", "Compliance", "Bookkeeping", "Billing",
    ],
    "Finance & Banking": [
        "Financial Analysis", "Financial Modeling", "Valuation", "DCF", "Risk Management",
        "Credit Analysis", "Underwriting", "Portfolio Management", "Investment Banking",
        "Corporate Finance", "Wealth Management", "Treasury", "FP&A", "Forecasting",
        "Budgeting", "Bloomberg", "Microsoft Excel", "VBA", "SQL", "Loan Origination",
        "Commercial Banking", "Asset Management", "Equities", "Fixed Income", "KYC", "AML",
        "Mergers & Acquisitions", "Capital Markets", "Compliance",
    ],
    "Human Resources": [
        "Recruiting", "Talent Acquisition", "Interviewing", "Onboarding", "Employee Relations",
        "HRIS", "Workday", "ADP", "Payroll", "Compensation & Benefits", "Performance Management",
        "Training & Development", "Labor Law", "Employment Law", "Compliance", "Sourcing",
        "LinkedIn Recruiter", "Applicant Tracking System", "ATS", "Conflict Resolution",
        "Succession Planning", "Workforce Planning", "Benefits Administration", "OSHA",
        "SHRM", "Microsoft Excel", "People Operations",
    ],
    "Healthcare": [
        "Patient Care", "Clinical Assessment", "Nursing", "Medication Administration",
        "Electronic Health Records", "EHR", "EMR", "Epic", "HIPAA", "CPR", "BLS", "ACLS",
        "Vital Signs", "Triage", "Medical Terminology", "ICD-10", "Medical Billing",
        "Care Coordination", "Infection Control", "Phlebotomy", "Case Management",
        "Pharmacy", "Pharmacology", "Clinical Trials", "Quality Assurance", "Wound Care",
    ],
    "Engineering & Construction": [
        "AutoCAD", "SolidWorks", "Revit", "CAD", "BIM", "Project Management",
        "Structural Analysis", "Civil Engineering", "Mechanical Engineering", "Electrical Engineering",
        "HVAC", "PLC", "Quality Control", "Six Sigma", "Lean Manufacturing", "OSHA",
        "Blueprint Reading", "Construction Management", "Scheduling", "Cost Estimation",
        "Primavera", "MS Project", "MATLAB", "ISO 9001", "Maintenance", "Root Cause Analysis",
        "Safety Compliance", "Inspection", "Procurement",
    ],
    "Hospitality & Culinary": [
        "Culinary Arts", "Menu Planning", "Food Preparation", "Food Safety", "HACCP", "ServSafe",
        "Kitchen Management", "Inventory Control", "Cost Control", "Hospitality",
        "Guest Relations", "Front Office", "Customer Service", "Reservation Systems",
        "Opera PMS", "Banquet Operations", "Catering", "Beverage Management", "Scheduling",
        "Staff Training", "Sanitation", "Pastry", "Fine Dining", "Event Planning",
        "Point of Sale", "POS",
    ],
    "Design & Creative": [
        "Adobe Photoshop", "Adobe Illustrator", "Adobe InDesign", "Creative Suite",
        "Graphic Design", "UI Design", "UX Design", "UX Research", "Wireframing",
        "Prototyping", "Figma", "Sketch", "Typography", "Layout", "Branding",
        "Visual Design", "Interior Design", "AutoCAD", "3D Modeling", "Animation",
        "Video Editing", "After Effects", "Premiere", "Print Design", "HTML", "CSS",
        "Web Design", "User Research", "Art Direction",
    ],
    "Education & Training": [
        "Curriculum Development", "Lesson Planning", "Classroom Management", "Teaching",
        "Instructional Design", "Classroom Assessment", "Differentiated Instruction", "Tutoring",
        "ESL", "Special Education", "Student Engagement", "Academic Advising",
        "E-Learning", "LMS", "Blackboard", "Canvas", "Public Speaking", "Mentoring",
        "Training Delivery", "Workshop Facilitation", "Early Childhood Education",
        "Educational Technology", "Grading", "Parent Communication",
    ],
    "Logistics & Aviation": [
        "Supply Chain Management", "Logistics", "Inventory Management", "Warehouse Management",
        "WMS", "Procurement", "Purchasing", "Freight", "Shipping", "Warehouse Receiving",
        "Import/Export", "Customs", "Transportation", "Fleet Management", "SAP",
        "ERP", "Forecasting", "Demand Planning", "Vendor Management", "Forklift",
        "Aviation", "Flight Operations", "Aircraft Maintenance", "FAA", "Safety Compliance",
        "Quality Assurance", "Dispatch", "Route Optimization",
    ],
}

ALL_LEXICON_SKILLS: List[str] = sorted(
    {s for skills in BALANCED_SKILL_LEXICON.values() for s in skills},
    key=lambda x: (-len(x), x.lower()),
)

# Neutral literal synonym clusters ONLY (excludes non-substitutable pairs like Docker/K8s,
# Financial/Tax Accounting, UI/UX Research, SEO/Performance Marketing, Sales/BD, HTML/JS).
ORACLE_EQUIVALENT_SYNONYMS: Dict[str, Set[str]] = {
    "meta ads": {"facebook ads", "meta ads"},
    "facebook ads": {"facebook ads", "meta ads"},
    "adobe photoshop": {"photoshop", "adobe photoshop"},
    "photoshop": {"photoshop", "adobe photoshop"},
    "adobe illustrator": {"illustrator", "adobe illustrator"},
    "illustrator": {"illustrator", "adobe illustrator"},
    "adobe indesign": {"indesign", "adobe indesign"},
    "indesign": {"indesign", "adobe indesign"},
    "electronic health records": {"ehr", "emr", "electronic health records"},
    "ehr": {"ehr", "emr", "electronic health records"},
    "emr": {"ehr", "emr", "electronic health records"},
    "applicant tracking system": {"ats", "applicant tracking system"},
    "ats": {"ats", "applicant tracking system"},
    "warehouse management": {"wms", "warehouse management"},
    "wms": {"wms", "warehouse management"},
    "point of sale": {"pos", "point of sale"},
    "pos": {"pos", "point of sale"},
    "microsoft excel": {"excel", "microsoft excel", "ms excel"},
    "customer relationship management": {"crm", "customer relationship management"},
    "crm": {"crm", "customer relationship management"},
}

INDEPENDENT_DOMAIN_COMPAT: Dict[Tuple[str, str], float] = {
    ("IT & Software", "IT & Software"): 1.0,
    ("Marketing & Digital Media", "Marketing & Digital Media"): 1.0,
    ("Sales & Business Development", "Sales & Business Development"): 1.0,
    ("Accounting & Auditing", "Accounting & Auditing"): 1.0,
    ("Finance & Banking", "Finance & Banking"): 1.0,
    ("Human Resources", "Human Resources"): 1.0,
    ("Healthcare", "Healthcare"): 1.0,
    ("Engineering & Construction", "Engineering & Construction"): 1.0,
    ("Hospitality & Culinary", "Hospitality & Culinary"): 1.0,
    ("Design & Creative", "Design & Creative"): 1.0,
    ("Education & Training", "Education & Training"): 1.0,
    ("Logistics & Aviation", "Logistics & Aviation"): 1.0,
    # Adjacent cross-industry relatedness (symmetric helpers filled below)
    ("Accounting & Auditing", "Finance & Banking"): 0.72,
    ("Marketing & Digital Media", "Sales & Business Development"): 0.65,
    ("Marketing & Digital Media", "Design & Creative"): 0.62,
    ("IT & Software", "Design & Creative"): 0.50,
    ("IT & Software", "Engineering & Construction"): 0.45,
    ("Engineering & Construction", "Logistics & Aviation"): 0.50,
    ("Human Resources", "Education & Training"): 0.50,
    ("Human Resources", "Sales & Business Development"): 0.45,
    ("Hospitality & Culinary", "Sales & Business Development"): 0.42,
}

CERT_PATTERNS = [
    ("CPA", r"\bCPA\b|Certified Public Accountant"),
    ("CFA", r"\bCFA\b|Chartered Financial Analyst"),
    ("ACCA", r"\bACCA\b"),
    ("PMP", r"\bPMP\b|Project Management Professional"),
    ("SHRM-CP", r"\bSHRM(?:-[CS]P)?\b|\bPHR\b|\bSPHR\b"),
    ("RN", r"\bRegistered Nurse\b|\bRN license\b|\bRN\b"),
    ("CNA", r"\bCNA\b|Certified Nursing Assistant"),
    ("LPN", r"\bLPN\b|Licensed Practical Nurse"),
    ("BLS", r"\bBLS\b|Basic Life Support"),
    ("CPR", r"\bCPR\b"),
    ("ACLS", r"\bACLS\b"),
    ("AWS Certified Solutions Architect", r"AWS Certified Solutions Architect"),
    ("AWS Certified", r"AWS Certified"),
    ("CCNA", r"\bCCNA\b"),
    ("CISSP", r"\bCISSP\b"),
    ("Six Sigma", r"Six Sigma|Green Belt|Black Belt"),
    ("ServSafe", r"\bServSafe\b"),
    ("TEFL", r"\bTEFL\b|\bTESOL\b|\bCELTA\b"),
    ("PE License", r"\bProfessional Engineer\b|\bPE license\b"),
]

LANG_REGEXES = [
    ("English", r"\bEnglish\b"),
    ("Spanish", r"\bSpanish\b"),
    ("French", r"\bFrench\b"),
    ("German", r"\bGerman\b"),
    ("Japanese", r"\bJapanese\b|\bJLPT\b"),
    ("Chinese", r"\bChinese\b|\bMandarin\b|\bHSK\b"),
    ("Korean", r"\bKorean\b|\bTOPIK\b"),
]

MAJOR_KEYWORDS_BY_INDUSTRY: Dict[str, List[str]] = {
    "IT & Software": ["computer science", "software engineering", "information technology", "computer engineering", "information systems"],
    "Marketing & Digital Media": ["marketing", "communications", "journalism", "public relations", "advertising", "digital media", "business"],
    "Sales & Business Development": ["business administration", "marketing", "sales", "economics", "commerce", "management"],
    "Accounting & Auditing": ["accounting", "auditing", "taxation", "finance", "commerce"],
    "Finance & Banking": ["finance", "economics", "banking", "accounting", "mathematics", "statistics", "business"],
    "Human Resources": ["human resources", "psychology", "business administration", "management", "labor relations", "sociology"],
    "Healthcare": ["nursing", "healthcare", "medicine", "pharmacy", "biology", "public health", "health administration", "medical"],
    "Engineering & Construction": ["mechanical engineering", "civil engineering", "electrical engineering", "engineering", "construction", "architecture", "manufacturing"],
    "Hospitality & Culinary": ["hospitality", "culinary", "hotel management", "tourism", "food service", "restaurant", "business"],
    "Design & Creative": ["graphic design", "design", "fine arts", "visual", "industrial design", "multimedia", "art"],
    "Education & Training": ["education", "teaching", "pedagogy", "curriculum", "english", "mathematics", "early childhood"],
    "Logistics & Aviation": ["supply chain", "logistics", "operations management", "aviation", "transportation", "industrial engineering", "business"],
}


def get_domain_compat(a: str, b: str) -> float:
    if (a, b) in INDEPENDENT_DOMAIN_COMPAT:
        return INDEPENDENT_DOMAIN_COMPAT[(a, b)]
    if (b, a) in INDEPENDENT_DOMAIN_COMPAT:
        return INDEPENDENT_DOMAIN_COMPAT[(b, a)]
    return 0.15


def strip_tags(s: str) -> str:
    txt = html_lib.unescape(s or "")
    txt = re.sub(r"<br\s*/?>", "\n", txt, flags=re.I)
    txt = re.sub(r"</?(?:li|p|div|tr)[^>]*>", "\n", txt, flags=re.I)
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = re.sub(r"[ \t\r]+", " ", txt)
    txt = re.sub(r"\n+", "\n", txt)
    return txt.strip()


def parse_month_year(raw: str) -> Optional[Tuple[int, int]]:
    s = (raw or "").strip()
    if not s:
        return None
    if re.search(r"\b(current|present|now|till date|today)\b", s, re.I):
        return (EVAL_YEAR, EVAL_MONTH)
    m = re.search(r"(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[\s,/.-]*((?:19|20)\d{2})", s, re.I)
    months = {
        "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
        "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
    }
    if m:
        mon = months[m.group(1)[:3].lower()]
        yr = int(m.group(2))
        return (yr, mon)
    m2 = re.search(r"\b(\d{1,2})/((?:19|20)\d{2})\b", s)
    if m2:
        mon = min(max(int(m2.group(1)), 1), 12)
        yr = int(m2.group(2))
        return (yr, mon)
    m3 = re.search(r"\b((?:19|20)\d{2})\b", s)
    if m3:
        return (int(m3.group(1)), 6)
    return None


def fmt_iso(ym: Optional[Tuple[int, int]]) -> Optional[str]:
    if not ym:
        return None
    y, m = ym
    y = min(max(y, 1960), EVAL_YEAR)
    m = min(max(m, 1), 12)
    return f"{y:04d}-{m:02d}-01T00:00:00Z"


_SKILL_BOUNDARY_REGEXES: Dict[str, re.Pattern] = {
    sk: re.compile(rf"(?<![A-Za-z0-9_]){re.escape(sk)}(?![A-Za-z0-9_])", re.I)
    for sk in ALL_LEXICON_SKILLS
}


def extract_lexicon_skills(text: str, extra_priority_industry: Optional[str] = None) -> List[str]:
    if not text:
        return []
    text_low = text.lower()
    found: List[str] = []
    seen_lower: Set[str] = set()
    # Check industry-specific list first, then full lexicon
    ordered_pool = []
    if extra_priority_industry and extra_priority_industry in BALANCED_SKILL_LEXICON:
        ordered_pool.extend(BALANCED_SKILL_LEXICON[extra_priority_industry])
    ordered_pool.extend(ALL_LEXICON_SKILLS)

    for sk in ordered_pool:
        low = sk.lower()
        if low in seen_lower or low not in text_low:
            continue
        if _SKILL_BOUNDARY_REGEXES[sk].search(text):
            found.append(sk)
            seen_lower.add(low)
    return found


def classify_cv_industry(row: Dict[str, str]) -> Optional[str]:
    cat = (row.get("Category") or "").strip()
    txt = (row.get("Resume_str") or "")[:1500].lower()
    raw_jt = re.findall(r'class="[^"]*jobtitle[^"]*"[^>]*>(.*?)</(?:div|span)>', row.get("Resume_html", ""), re.S)
    jt = re.sub(r"<[^>]+>", " ", " ".join(raw_jt)).lower()
    combo = jt + " " + txt[:700]

    if cat == "HEALTHCARE":
        if any(k in combo for k in ["nurse", "cna", "medical", "patient", "clinical", "health", "pharmacy", "hospital", "care"]):
            return "Healthcare"
        return None
    if cat == "CHEF":
        if any(k in combo for k in ["nursing", "cna license", "registered nurse", "patient care"]):
            return None  # filter out known mislabeled nursing CVs under CHEF in Kaggle dataset
        if any(k in combo for k in ["chef", "cook", "culinary", "kitchen", "pastry", "restaurant", "hospitality", "hotel", "food", "catering"]):
            return "Hospitality & Culinary"
        return None
    if cat == "INFORMATION-TECHNOLOGY":
        if any(k in combo for k in ["software", "developer", "network", "system", "it ", "database", "programmer", "support", "analyst", "engineer", "security", "web"]):
            return "IT & Software"
        return "IT & Software"
    if cat in ("DIGITAL-MEDIA", "PUBLIC-RELATIONS"):
        return "Marketing & Digital Media"
    if cat in ("SALES", "BUSINESS-DEVELOPMENT"):
        return "Sales & Business Development"
    if cat == "ACCOUNTANT":
        return "Accounting & Auditing"
    if cat in ("FINANCE", "BANKING"):
        return "Finance & Banking"
    if cat == "HR":
        return "Human Resources"
    if cat in ("ENGINEERING", "CONSTRUCTION", "AUTOMOBILE"):
        return "Engineering & Construction"
    if cat in ("DESIGNER", "ARTS"):
        return "Design & Creative"
    if cat == "TEACHER":
        return "Education & Training"
    if cat == "AVIATION":
        return "Logistics & Aviation"
    return None


def classify_jd_industry(row: Dict[str, str]) -> Optional[Tuple[str, str]]:
    """Return (macro_industry, job_family) or None if ambiguous."""
    title = (row.get("title") or "").lower()
    func = (row.get("function") or "").lower()
    ind = (row.get("industry") or "").lower()

    if any(k in title for k in ["software", "developer", "programmer", "frontend", "front end", "backend", "full stack", "devops", "cloud engineer", "qa ", "sdet", "network engineer", "sysadmin", "system administrator", "ios ", "android ", "web engineer", "data engineer", "data scientist", "data analyst"]):
        if any(k in title for k in ["frontend", "front end", "ui developer", "react", "angular", "javascript"]):
            return ("IT & Software", "Frontend & Web")
        if any(k in title for k in ["devops", "cloud", "network", "sysadmin", "system administrator", "infrastructure"]):
            return ("IT & Software", "DevOps & Infrastructure")
        if any(k in title for k in ["data", "qa ", "sdet", "test", "security"]):
            return ("IT & Software", "Data / QA / Security")
        return ("IT & Software", "Backend & Fullstack")

    if any(k in title for k in ["accountant", "accounting", "auditor", "tax ", "controller", "bookkeeper"]):
        if "tax" in title or "audit" in title:
            return ("Accounting & Auditing", "Tax & Audit")
        if "controller" in title or "senior" in title or "manager" in title:
            return ("Accounting & Auditing", "Senior / Controller Accounting")
        return ("Accounting & Auditing", "General Ledger & Staff Accounting")

    if any(k in title for k in ["financial analyst", "finance manager", "bank", "investment", "underwriter", "wealth", "credit ", "loan ", "treasury"]):
        if any(k in title for k in ["bank", "loan", "credit", "teller"]):
            return ("Finance & Banking", "Banking & Credit")
        if any(k in title for k in ["investment", "wealth", "underwriter", "risk", "equity"]):
            return ("Finance & Banking", "Investment & Risk")
        return ("Finance & Banking", "Financial Analysis & FP&A")

    if any(k in title for k in ["sales", "account executive", "business development", "account manager", "territory manager"]):
        if "business development" in title:
            return ("Sales & Business Development", "Business Development")
        if "manager" in title or "director" in title or "vp" in title or "lead" in title:
            return ("Sales & Business Development", "Sales Management")
        return ("Sales & Business Development", "Account Executive & Inside Sales")

    if any(k in title for k in ["marketing", "seo", "sem", "social media", "content", "brand ", "copywriter", "public relations", "pr ", "growth"]):
        if any(k in title for k in ["seo", "sem", "ppc", "performance", "growth", "paid"]):
            return ("Marketing & Digital Media", "Performance & Growth Marketing")
        if any(k in title for k in ["content", "copywriter", "social media", "pr ", "public relations", "communications"]):
            return ("Marketing & Digital Media", "Content, Social & PR")
        return ("Marketing & Digital Media", "Brand & Marketing Management")

    if any(k in title for k in ["recruiter", "human resources", "hr ", "talent acquisition", "people operations", "compensation", "hris"]):
        if any(k in title for k in ["recruiter", "talent acquisition", "sourcer"]):
            return ("Human Resources", "Talent Acquisition & Recruiting")
        if any(k in title for k in ["manager", "director", "bp", "partner"]):
            return ("Human Resources", "HRBP & HR Management")
        return ("Human Resources", "HR Operations & Compensation")

    if any(k in title for k in ["nurse", "rn ", "medical", "pharmacist", "physician", "clinical", "therapist", "dental", "healthcare"]):
        if any(k in title for k in ["nurse", "rn ", "lpn", "cna"]):
            return ("Healthcare", "Nursing & Clinical Care")
        if any(k in title for k in ["pharmac", "lab", "therapist", "physician", "dental"]):
            return ("Healthcare", "Allied Health & Pharmacy")
        return ("Healthcare", "Healthcare Operations & Billing")

    if any(k in title for k in ["mechanical", "civil", "electrical", "structural", "manufacturing", "plant engineer", "construction", "industrial engineer", "project engineer"]):
        if any(k in title for k in ["civil", "structural", "construction"]):
            return ("Engineering & Construction", "Civil & Construction")
        if any(k in title for k in ["electrical", "plc", "automation", "controls"]):
            return ("Engineering & Construction", "Electrical & Controls")
        return ("Engineering & Construction", "Mechanical & Manufacturing")

    if any(k in title for k in ["chef", "cook", "culinary", "hotel", "hospitality", "restaurant", "front desk", "housekeeping", "catering"]):
        if any(k in title for k in ["chef", "cook", "culinary", "kitchen", "pastry"]):
            return ("Hospitality & Culinary", "Culinary & Kitchen")
        if any(k in title for k in ["hotel", "front desk", "guest", "housekeeping"]):
            return ("Hospitality & Culinary", "Hotel & Front Office")
        return ("Hospitality & Culinary", "Restaurant & F&B Management")

    if any(k in title for k in ["designer", "ui/ux", "ux ", "ui ", "illustrator", "graphic", "art director", "creative director", "interior design"]):
        if any(k in title for k in ["ui", "ux", "product designer", "web designer", "interaction"]):
            return ("Design & Creative", "UI/UX & Digital Product Design")
        if any(k in title for k in ["graphic", "illustrator", "visual", "print"]):
            return ("Design & Creative", "Graphic & Visual Design")
        return ("Design & Creative", "Creative Direction & Spatial Design")

    if any(k in title for k in ["teacher", "instructor", "professor", "tutor", "educator", "lecturer", "esl", "special education", "academic advisor", "curriculum", "training specialist"]):
        if any(k in title for k in ["esl", "english", "language", "online"]):
            return ("Education & Training", "ESL & Online Instruction")
        if any(k in title for k in ["corporate", "trainer", "training", "instructional", "curriculum"]):
            return ("Education & Training", "Corporate Training & Instructional Design")
        return ("Education & Training", "K-12 & Academic Teaching")

    if any(k in title for k in ["supply chain", "logistics", "warehouse", "procurement", "purchasing", "aviation", "pilot", "flight", "dispatch", "inventory"]):
        if any(k in title for k in ["aviation", "pilot", "flight", "aircraft"]):
            return ("Logistics & Aviation", "Aviation Operations")
        if any(k in title for k in ["procurement", "purchasing", "buyer"]):
            return ("Logistics & Aviation", "Procurement & Sourcing")
        return ("Logistics & Aviation", "Supply Chain & Warehouse")

    return None


def parse_resume_row(row: Dict[str, str], verified_industry: str) -> Optional[Dict[str, Any]]:
    html = row.get("Resume_html") or ""
    raw_str = re.sub(r"\s+", " ", row.get("Resume_str") or "").strip()
    if len(raw_str) < 200:
        return None

    parts = re.split(r'<div[^>]*class="[^"]*sectiontitle[^"]*"[^>]*>', html)
    sections: Dict[str, str] = {}
    if len(parts) > 1:
        for p in parts[1:]:
            end_div = p.find("</div>")
            if end_div == -1:
                continue
            sec_title = strip_tags(p[:end_div]).lower()
            sec_body = p[end_div + 6 :]
            sections[sec_title] = sections.get(sec_title, "") + "\n" + sec_body

    # Desired title: take first jobtitle or header title
    jobtitles = [strip_tags(x) for x in re.findall(r'<[^>]*class="[^"]*jobtitle[^"]*"[^>]*>(.*?)</(?:span|div)>', html, re.S)]
    jobtitles = [j for j in jobtitles if j]
    desired_title = jobtitles[0][:120] if jobtitles else verified_industry

    # Summary
    summary_text = ""
    for k, v in sections.items():
        if any(t in k for t in ["summary", "profile", "objective", "overview", "highlights", "focus"]):
            summary_text = strip_tags(v)[:600]
            if summary_text:
                break
    if not summary_text:
        summary_text = raw_str[:450]

    # Parse structured Work Experiences from paragraph blocks inside experience sections
    exp_html = ""
    for k, v in sections.items():
        if any(t in k for t in ["experience", "work history", "employment"]):
            exp_html += "\n" + v
    if not exp_html:
        exp_html = html

    work_experiences: List[Dict[str, Any]] = []
    para_blocks = re.split(r'<div[^>]*class="[^"]*\bparagraph\b[^"]*"[^>]*>', exp_html)
    for blk in para_blocks:
        if 'class="jobtitle"' not in blk and "jobtitle" not in blk:
            continue
        jt_m = re.search(r'<[^>]*class="[^"]*jobtitle[^"]*"[^>]*>(.*?)</(?:span|div)>', blk, re.S)
        title = strip_tags(jt_m.group(1)) if jt_m else ""
        if not title:
            continue
        comp_m = re.search(r'<[^>]*class="[^"]*companyname[^"]*"[^>]*>(.*?)</(?:span|div)>', blk, re.S)
        comp = strip_tags(comp_m.group(1)) if comp_m else "Employer"
        dates_raw = re.findall(r'<[^>]*class="[^"]*jobdates[^"]*"[^>]*>(.*?)</(?:span|div)>', blk, re.S)
        dates_clean = [strip_tags(d) for d in dates_raw if strip_tags(d)]
        start_ym = parse_month_year(dates_clean[0]) if len(dates_clean) >= 1 else None
        end_raw = dates_clean[1] if len(dates_clean) >= 2 else ""
        is_current = bool(re.search(r"\b(current|present|now)\b", end_raw, re.I))
        end_ym = (EVAL_YEAR, EVAL_MONTH) if is_current else parse_month_year(end_raw)
        if start_ym and end_ym and end_ym < start_ym:
            end_ym = start_ym

        desc_m = re.search(r'<[^>]*class="[^"]*jobline[^"]*"[^>]*>(.*)', blk, re.S)
        desc = strip_tags(desc_m.group(1))[:650] if desc_m else strip_tags(blk)[:450]
        work_experiences.append({
            "company_name": comp[:100] or "Employer",
            "position_title": title[:120],
            "start_date": fmt_iso(start_ym),
            "end_date": None if is_current else fmt_iso(end_ym),
            "is_current": is_current,
            "description": desc,
            "achievements": "",
        })
        if len(work_experiences) >= 6:
            break

    # Parse Educations
    educations: List[Dict[str, Any]] = []
    edu_html = ""
    for k, v in sections.items():
        if "education" in k or "academic" in k or "training" in k:
            edu_html += "\n" + v
    if edu_html:
        edu_blocks = re.split(r'<div[^>]*class="[^"]*\bparagraph\b[^"]*"[^>]*>', edu_html)
        for blk in edu_blocks:
            deg_m = re.search(r'<[^>]*class="[^"]*degree[^"]*"[^>]*>(.*?)</(?:span|div)>', blk, re.S)
            prog_m = re.search(r'<[^>]*class="[^"]*programline[^"]*"[^>]*>(.*?)</(?:span|div)>', blk, re.S)
            sch_m = re.search(r'<[^>]*class="[^"]*companyname[^"]*"[^>]*>(.*?)</(?:span|div)>', blk, re.S)
            deg = strip_tags(deg_m.group(1)) if deg_m else ""
            prog = strip_tags(prog_m.group(1)) if prog_m else ""
            sch = strip_tags(sch_m.group(1)) if sch_m else ""
            txt_blk = strip_tags(blk)
            if not (deg or prog or sch):
                continue
            if deg.upper() in ("N/A", "NONE", "") and not prog:
                continue
            educations.append({
                "school_name": (sch or "University")[:120],
                "major": (prog or None)[:120] if prog else None,
                "degree": (deg if deg and deg.upper() != "N/A" else None),
                "start_date": None,
                "end_date": None,
                "description": txt_blk[:240],
            })
            if len(educations) >= 3:
                break

    # Parse Skills: explicit Skills section + industry lexicon scan on highlights/experience
    raw_skills: List[str] = []
    for k, v in sections.items():
        if any(t in k for t in ["skill", "highlight", "competenc", "qualifications"]):
            sec_txt = strip_tags(v)
            for tok in re.split(r"[,;\n•|·]+", sec_txt):
                tok = tok.strip(" .:-")
                if 2 <= len(tok) <= 45 and len(tok.split()) <= 5 and not re.match(r"^\d+$", tok):
                    raw_skills.append(tok)
    lex_skills = extract_lexicon_skills(raw_str[:4500], verified_industry)
    merged_skills: List[str] = []
    seen_sk: Set[str] = set()
    for sk in lex_skills + raw_skills:
        low = sk.lower()
        if low not in seen_sk:
            merged_skills.append(sk)
            seen_sk.add(low)
        if len(merged_skills) >= 20:
            break

    # Certificates & Languages (verified only when explicitly present)
    certs: List[Dict[str, Any]] = []
    seen_c: Set[str] = set()
    cert_sec_text = "\n".join(strip_tags(v) for k, v in sections.items() if "certif" in k or "license" in k)
    scan_cert_text = cert_sec_text + "\n" + summary_text
    for cname, pat in CERT_PATTERNS:
        if re.search(pat, scan_cert_text):
            if cname not in seen_c:
                certs.append({"certificate_name": cname, "issuing_organization": "Verified in CV"})
                seen_c.add(cname)

    langs: List[Dict[str, Any]] = []
    seen_l: Set[str] = set()
    lang_sec_text = "\n".join(strip_tags(v) for k, v in sections.items() if "language" in k)
    for lname, pat in LANG_REGEXES:
        if re.search(pat, lang_sec_text, re.I):
            prof = "Fluent" if re.search(r"fluent|native|bilingual|proficient", lang_sec_text, re.I) else "Working"
            if lname not in seen_l:
                langs.append({"language": lname, "proficiency": prof})
                seen_l.add(lname)
    # IELTS / TOEIC explicit mentions anywhere in CV
    ielts_m = re.search(r"\bIELTS\s*[:\-]?\s*([4-9](?:\.[05])?)", raw_str, re.I)
    if ielts_m:
        langs = [l for l in langs if l["language"] != "English"] + [{"language": "English", "proficiency": f"IELTS {ielts_m.group(1)}"}]

    dated_exps = sum(1 for e in work_experiences if e.get("start_date"))
    completeness = "COMPLETE"
    if not educations and dated_exps == 0:
        completeness = "SPARSE_NO_EDU_NO_DATES"
    elif not educations:
        completeness = "PARTIAL_NO_EDU"
    elif dated_exps == 0:
        completeness = "PARTIAL_NO_DATES"

    return {
        "candidate_id": f"KAG-{row['ID']}",
        "csv_category": row["Category"].strip(),
        "verified_industry": verified_industry,
        "completeness_tier": completeness,
        "raw_text_digest": hashlib.sha256(raw_str[:500].encode("utf-8")).hexdigest()[:16],
        "raw_text_word_count": len(raw_str.split()),
        "profile": {
            "profile": {
                "desired_title": desired_title,
                "professional_summary": summary_text,
            },
            "skills": [{"skill_name": s, "proficiency_level": "INTERMEDIATE", "is_primary": i < 5} for i, s in enumerate(merged_skills)],
            "work_experiences": work_experiences,
            "educations": educations,
            "projects": [],
            "certificates": certs,
            "languages": langs,
        },
    }


def map_jd_years_and_level(row: Dict[str, str], req_text: str) -> Tuple[float, str, str]:
    req_exp_col = (row.get("required_experience") or "").strip()
    # Explicit years in text first
    yrs = None
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:-\s*\d+(?:\.\d+)?)?\+?\s*years?(?:\s+of)?\s+(?:experience|work)", req_text, re.I)
    if m:
        yrs = float(m.group(1))
        yrs = min(yrs, 15.0)
    col_map = {
        "Internship": (0.0, "INTERN", "ADVISORY"),
        "Entry level": (0.5, "FRESHER", "ADVISORY"),
        "Associate": (2.0, "JUNIOR", "REQUIRED"),
        "Mid-Senior level": (4.0, "SENIOR", "REQUIRED"),
        "Director": (7.0, "LEAD", "REQUIRED"),
        "Executive": (10.0, "DIRECTOR", "REQUIRED"),
        "Not Applicable": (0.0, "MIDDLE", "ADVISORY"),
        "": (1.0, "MIDDLE", "ADVISORY"),
    }
    def_yrs, exp_lvl, mode = col_map.get(req_exp_col, (1.0, "MIDDLE", "ADVISORY"))
    final_yrs = yrs if yrs is not None else def_yrs
    if final_yrs >= 7.0:
        seniority_band = "Senior / Leadership"
    elif final_yrs >= 3.0:
        seniority_band = "Mid-Senior"
    else:
        seniority_band = "Entry / Associate"
    return final_yrs, exp_lvl, seniority_band


def parse_jd_row(row: Dict[str, str], macro_industry: str, job_family: str) -> Optional[Dict[str, Any]]:
    desc = re.sub(r"\s+", " ", row.get("description") or "").strip()
    req = re.sub(r"\s+", " ", row.get("requirements") or "").strip()
    if len(desc) < 150 or len(req) < 120:
        return None
    full_text = f"{row['title']}\n{desc}\n{req}"
    req_skills = extract_lexicon_skills(req, macro_industry)
    desc_skills = extract_lexicon_skills(desc, macro_industry)
    if len(req_skills) < 2 and len(req_skills) + len(desc_skills) < 3:
        return None

    # Split mandatory (present in requirements, up to 5) vs preferred (remaining up to 3)
    mandatory = req_skills[:5] if req_skills else desc_skills[:3]
    preferred = [s for s in (req_skills[5:] + desc_skills) if s not in mandatory][:3]
    req_skill_objs = (
        [{"skill_name": s, "is_mandatory": True, "minimum_years": 0.0} for s in mandatory]
        + [{"skill_name": s, "is_mandatory": False, "minimum_years": 0.0} for s in preferred]
    )

    final_yrs, exp_lvl, seniority_band = map_jd_years_and_level(row, req)

    # Required education line appended cleanly to requirements if structured column sets it
    req_edu_col = (row.get("required_education") or "").strip()
    req_full = req
    if req_edu_col in ("Bachelor's Degree", "Master's Degree", "Doctorate", "Associate Degree"):
        majors = MAJOR_KEYWORDS_BY_INDUSTRY.get(macro_industry, [])
        if req_edu_col.lower().split("'")[0] not in req.lower():
            req_full += f"\nEducation requirement: {req_edu_col} in {', '.join(majors[:3])}."

    # Mandatory certs if explicitly stated in requirements
    req_certs = []
    for cname, pat in CERT_PATTERNS:
        if re.search(pat, req):
            is_mand = bool(re.search(rf"(?:required|must hold|must have|licensed|active).{{0,40}}{pat}|{pat}.{{0,40}}(?:required|license)", req, re.I))
            req_certs.append({"certificate_name": cname, "is_mandatory": is_mand})
            if len(req_certs) >= 2:
                break

    # Languages ONLY when explicitly required in requirements (e.g., IELTS/TOEFL/TOEIC exam or non-English bilingual)
    req_langs = []
    for lname, pat in LANG_REGEXES:
        if lname == "English":
            if re.search(r"\b(?:IELTS|TOEFL|TOEIC)\b", req, re.I):
                prof = "IELTS 6.5" if "IELTS" in req else "TOEIC 750"
                req_langs.append({"language": "English", "proficiency": prof, "is_mandatory": True})
        elif re.search(rf"(?:fluent|bilingual|required|must speak|proficiency).{{0,30}}{pat}|{pat}.{{0,25}}(?:required|fluent|preferred)", req, re.I):
            req_langs.append({"language": lname, "proficiency": "Fluent", "is_mandatory": True})

    return {
        "jd_id": f"HF-{row['job_id']}",
        "macro_industry": macro_industry,
        "job_family": job_family,
        "seniority_band": seniority_band,
        "raw_industry": row.get("industry") or "",
        "raw_function": row.get("function") or "",
        "required_education_label": req_edu_col,
        "job_payload": {
            "id": f"HF-{row['job_id']}",
            "title": row["title"].strip(),
            "description": desc[:2200],
            "requirements": req_full[:2200],
            "required_experience_years": final_yrs,
            "experience_level": exp_lvl,
            "level_requirement_mode": "REQUIRED" if final_yrs >= 2.0 else "ADVISORY",
            "required_skills": req_skill_objs,
            "required_certificates": req_certs,
            "required_languages": req_langs,
        },
    }


def _oracle_edu_degree_level(deg_str: Optional[str]) -> int:
    s = (deg_str or "").lower()
    if not s:
        return 0
    if any(k in s for k in ["phd", "doctor", "tiến sĩ"]):
        return 5
    if any(k in s for k in ["master", "mba", "thạc sĩ", "m.s", "m.a"]):
        return 4
    if any(k in s for k in ["bachelor", "b.s", "b.a", "b.sc", "cử nhân", "kỹ sư", "engineer"]):
        return 3
    if any(k in s for k in ["associate", "cao đẳng", "diploma", "vocational"]):
        return 2
    if any(k in s for k in ["high school", "ged", "thpt"]):
        return 1
    return 0


def _oracle_exp_relevant_years(exps: List[Dict[str, Any]], jd: Dict[str, Any]) -> Tuple[float, float, int]:
    """Independent non-overlapping interval calculator split into (total_years, relevant_years, unparsed_count)."""
    all_intervals: List[Tuple[dt.date, dt.date]] = []
    rel_intervals: List[Tuple[dt.date, dt.date]] = []
    unparsed = 0
    ind_kws = [w.lower() for w in MAJOR_KEYWORDS_BY_INDUSTRY.get(jd["macro_industry"], [])]
    jd_title_tokens = {w for w in re.findall(r"[a-z0-9]+", jd["job_payload"]["title"].lower()) if len(w) > 3}
    ind_skills = {s.lower() for s in BALANCED_SKILL_LEXICON.get(jd["macro_industry"], [])}

    for exp in exps:
        sd = exp.get("start_date")
        if not sd:
            unparsed += 1
            continue
        try:
            s_dt = dt.date.fromisoformat(sd[:10])
            e_str = exp.get("end_date")
            e_dt = dt.date(EVAL_YEAR, EVAL_MONTH, 1) if (exp.get("is_current") or not e_str) else dt.date.fromisoformat(e_str[:10])
            if e_dt < s_dt:
                continue
        except ValueError:
            unparsed += 1
            continue

        all_intervals.append((s_dt, e_dt))
        text_exp = f"{exp.get('position_title', '')} {exp.get('description', '')}".lower()
        is_rel = (
            any(t in text_exp for t in jd_title_tokens)
            or sum(1 for s in ind_skills if s in text_exp) >= 2
            or any(k in text_exp for k in ind_kws)
        )
        if is_rel:
            rel_intervals.append((s_dt, e_dt))

    def union_years(iv: List[Tuple[dt.date, dt.date]]) -> float:
        if not iv:
            return 0.0
        iv_sorted = sorted(iv, key=lambda x: x[0])
        merged = [iv_sorted[0]]
        for s, e in iv_sorted[1:]:
            if s <= merged[-1][1]:
                merged[-1] = (merged[-1][0], max(merged[-1][1], e))
            else:
                merged.append((s, e))
        days = sum((e - s).days for s, e in merged)
        return round(days / 365.25, 2)

    return union_years(all_intervals), union_years(rel_intervals), unparsed


def compute_independent_oracle(cv_rec: Dict[str, Any], jd_rec: Dict[str, Any], pair_tfidf_sim: float) -> Dict[str, Any]:
    """
    Non-Circular Independent Rubric Oracle:
      - Uses ZERO H-CAME V4 components (no SemanticMatcher, no ScoreEngine, no KG, no TransferEngine).
      - Separates Eligibility Gate Status (PASS / FAIL / UNKNOWN) from Competency Score (0-100 & Grade 0..4).
    """
    prof = cv_rec["profile"]
    jp = jd_rec["job_payload"]
    cv_ind = cv_rec["verified_industry"]
    jd_ind = jd_rec["macro_industry"]
    dom_compat = get_domain_compat(cv_ind, jd_ind)

    # Full candidate evidence corpus for lexical verification
    cand_skill_set = {s["skill_name"].lower() for s in prof["skills"]}
    exp_blob = " ".join(f"{e['position_title']} {e['description']}" for e in prof["work_experiences"]).lower()
    p_det = prof.get("profile") or {}
    full_cv_blob = f"{p_det.get('desired_title', '')} {p_det.get('professional_summary', '')} {' '.join(cand_skill_set)} {exp_blob}".lower()

    gate_failures: List[str] = []
    gate_unknowns: List[str] = []

    # 1. Skill Verification (literal + strictly neutral synonym cluster, NO disallowed cross-skill swaps)
    mand_skills = [s["skill_name"] for s in jp["required_skills"] if s["is_mandatory"]]
    opt_skills = [s["skill_name"] for s in jp["required_skills"] if not s["is_mandatory"]]

    def has_literal_skill(req_s: str) -> bool:
        low = req_s.lower()
        syns = ORACLE_EQUIVALENT_SYNONYMS.get(low, {low})
        for cand_tok in syns:
            if cand_tok in cand_skill_set:
                return True
            if re.search(rf"(?<![A-Za-z0-9_]){re.escape(cand_tok)}(?![A-Za-z0-9_])", full_cv_blob, re.I):
                return True
        return False

    mand_hits = sum(1 for s in mand_skills if has_literal_skill(s))
    opt_hits = sum(1 for s in opt_skills if has_literal_skill(s))
    mand_ratio = (mand_hits / len(mand_skills)) if mand_skills else 1.0
    opt_ratio = (opt_hits / len(opt_skills)) if opt_skills else 1.0
    skill_comp = (0.80 * mand_ratio + 0.20 * opt_ratio) * (0.40 + 0.60 * dom_compat)
    if dom_compat < 0.40:
        gate_failures.append("DOMAIN_MISMATCH")
    if mand_skills and mand_ratio < 0.75:
        gate_failures.append("SKILL")

    # 2. Independent Relevant Experience Check (never counts irrelevant industry experience toward required tenure!)
    req_yrs = float(jp.get("required_experience_years") or 0.0)
    total_yrs, rel_yrs, unparsed_cnt = _oracle_exp_relevant_years(prof["work_experiences"], jd_rec)
    if req_yrs > 0.0:
        if not prof["work_experiences"] or (total_yrs == 0.0 and unparsed_cnt > 0):
            gate_unknowns.append("EXPERIENCE_DATA_MISSING")
        elif rel_yrs + 0.1 < req_yrs * 0.80:
            gate_failures.append("EXPERIENCE")
    exp_dur_comp = 1.0 if req_yrs == 0.0 else min(1.0, rel_yrs / max(req_yrs, 0.5))
    exp_comp = (0.60 * exp_dur_comp + 0.40 * min(1.0, pair_tfidf_sim * 2.2)) * (0.30 + 0.70 * dom_compat)

    # 3. Independent Education Check (Degree + Major compatibility; Master wrong major FAILS too)
    req_edu_str = (jd_rec.get("required_education_label") or "").lower()
    req_deg_lvl = _oracle_edu_degree_level(req_edu_str)
    edu_comp = 0.75
    if req_deg_lvl >= 2:
        if not prof["educations"]:
            gate_unknowns.append("EDUCATION_DATA_MISSING")
            edu_comp = 0.0
        else:
            best_deg = max(_oracle_edu_degree_level(e.get("degree")) for e in prof["educations"])
            majors_ok_kws = MAJOR_KEYWORDS_BY_INDUSTRY.get(jd_ind, [])
            edu_text = " ".join(f"{e.get('major') or ''} {e.get('degree') or ''} {e.get('description') or ''}" for e in prof["educations"]).lower()
            major_match = any(k in edu_text for k in majors_ok_kws)
            # Adjacent engineering/business degree flexibility for associate/general business roles
            if not major_match and dom_compat >= 0.65:
                major_match = any(k in edu_text for k in MAJOR_KEYWORDS_BY_INDUSTRY.get(cv_ind, []))
            if best_deg < req_deg_lvl or (req_deg_lvl >= 3 and not major_match):
                gate_failures.append("EDUCATION")
                edu_comp = 0.35 if best_deg >= req_deg_lvl else 0.25
            else:
                edu_comp = 1.0

    # 4. Cert & Language Check (strict identity)
    cand_cert_names = {c["certificate_name"].lower() for c in prof["certificates"]}
    mand_certs = [c["certificate_name"] for c in jp["required_certificates"] if c["is_mandatory"]]
    for mc in mand_certs:
        if mc.lower() not in cand_cert_names and mc.lower() not in full_cv_blob:
            gate_failures.append("CERTIFICATE")
    cand_langs = {l["language"].lower() for l in prof["languages"]}
    mand_langs = [l["language"] for l in jp["required_languages"] if l["is_mandatory"]]
    for ml in mand_langs:
        if ml.lower() != "english" and ml.lower() not in cand_langs and ml.lower() not in full_cv_blob:
            gate_failures.append("LANGUAGE")
    other_comp = 0.85 if not ("CERTIFICATE" in gate_failures or "LANGUAGE" in gate_failures) else 0.20

    # Competency Score (0-100) using standard neutral rubric + TF-IDF lexical anchor
    raw_comp = 100.0 * (0.40 * skill_comp + 0.30 * exp_comp + 0.15 * edu_comp + 0.15 * other_comp)
    # Apply strict domain ceiling on cross-domain irrelevance
    if dom_compat < 0.40:
        raw_comp = min(raw_comp, 34.0)
    oracle_comp = round(min(100.0, max(0.0, raw_comp)), 2)

    if gate_failures:
        oracle_gate = "FAIL"
    elif gate_unknowns:
        oracle_gate = "UNKNOWN"
    else:
        oracle_gate = "PASS"

    if oracle_comp >= 78.0 and oracle_gate == "PASS":
        rel_grade = 4
    elif oracle_comp >= 62.0 and ("DOMAIN_MISMATCH" not in gate_failures):
        rel_grade = 3
    elif oracle_comp >= 42.0:
        rel_grade = 2
    elif oracle_comp >= 24.0:
        rel_grade = 1
    else:
        rel_grade = 0

    return {
        "oracle_gate_status": oracle_gate,
        "oracle_gate_failures": sorted(set(gate_failures)),
        "oracle_gate_unknowns": sorted(set(gate_unknowns)),
        "oracle_competency_score": oracle_comp,
        "oracle_relevance_grade": rel_grade,
        "oracle_domain_compat": dom_compat,
        "oracle_mandatory_skill_ratio": round(mand_ratio, 3),
        "oracle_total_years": total_yrs,
        "oracle_relevant_years": rel_yrs,
        "pair_tfidf_similarity": round(pair_tfidf_sim, 4),
    }


def build_track_1a(rng: random.Random) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    print("Loading Resume.csv & real_jobs.csv...")
    with open(RESUME_CSV, encoding="utf-8", errors="replace") as f:
        res_rows = list(csv.DictReader(f))
    with open(REAL_JOBS_CSV, encoding="utf-8", errors="replace") as f:
        job_rows = list(csv.DictReader(f))

    # 1. Parse and stratify CVs (100 per industry x 12 industries = 1,200 CVs)
    cvs_by_ind: Dict[str, List[Dict[str, Any]]] = collections.defaultdict(list)
    rejected_noisy_cv = 0
    for row in res_rows:
        ind = classify_cv_industry(row)
        if not ind or ind not in INDUSTRIES:
            rejected_noisy_cv += 1
            continue
        parsed = parse_resume_row(row, ind)
        if parsed and len(parsed["profile"]["skills"]) >= 3 and len(parsed["profile"]["work_experiences"]) >= 1:
            cvs_by_ind[ind].append(parsed)

    selected_cvs: List[Dict[str, Any]] = []
    cvs_pool_by_ind: Dict[str, List[Dict[str, Any]]] = {}
    for ind in INDUSTRIES:
        pool = cvs_by_ind[ind]
        # Prefer complete CVs first, keep ~12% incomplete/partial CVs for realistic missing-data testing
        complete = [c for c in pool if c["completeness_tier"] == "COMPLETE"]
        partial = [c for c in pool if c["completeness_tier"] != "COMPLETE"]
        rng.shuffle(complete)
        rng.shuffle(partial)
        picked = (complete[:88] + partial[:12])
        if len(picked) < 100:
            rem = [c for c in pool if c not in picked]
            picked.extend(rem[: 100 - len(picked)])
        picked = picked[:100]
        # Assign CV split tags: 40 train/dev, 20 val, 40 test (strict candidate holdout!)
        for idx, c in enumerate(picked):
            c["cv_split"] = "dev" if idx < 40 else ("val" if idx < 60 else "test")
        cvs_pool_by_ind[ind] = picked
        selected_cvs.extend(picked)

    # 2. Parse and stratify JDs (25 per industry x 12 industries = 300 JDs, covering >=3 job families & seniority)
    jds_by_ind_fam: Dict[Tuple[str, str], List[Dict[str, Any]]] = collections.defaultdict(list)
    for row in job_rows:
        cls = classify_jd_industry(row)
        if not cls:
            continue
        ind, fam = cls
        if ind not in INDUSTRIES:
            continue
        parsed_jd = parse_jd_row(row, ind, fam)
        if parsed_jd:
            jds_by_ind_fam[(ind, fam)].append(parsed_jd)

    selected_jds: List[Dict[str, Any]] = []
    jds_by_ind: Dict[str, List[Dict[str, Any]]] = collections.defaultdict(list)
    for ind in INDUSTRIES:
        fam_keys = sorted([k for k in jds_by_ind_fam if k[0] == ind])
        # Balance across job families and seniority bands
        picked_jds: List[Dict[str, Any]] = []
        per_fam_target = 25 // max(len(fam_keys), 1) + 1
        seen_jd_ids: Set[str] = set()
        for fk in fam_keys:
            fpool = jds_by_ind_fam[fk]
            # Sort by seniority variety
            by_sen = collections.defaultdict(list)
            for j in fpool:
                by_sen[j["seniority_band"]].append(j)
            ordered = []
            sen_lists = list(by_sen.values())
            for sl in sen_lists:
                rng.shuffle(sl)
            max_len = max((len(sl) for sl in sen_lists), default=0)
            for i in range(max_len):
                for sl in sen_lists:
                    if i < len(sl):
                        ordered.append(sl[i])
            for j in ordered:
                if len(picked_jds) >= 25:
                    break
                if sum(1 for x in picked_jds if x["job_family"] == fk[1]) >= per_fam_target + 2:
                    break
                if j["jd_id"] not in seen_jd_ids:
                    picked_jds.append(j)
                    seen_jd_ids.add(j["jd_id"])
        # Top up to 25 if needed
        if len(picked_jds) < 25:
            leftover = [j for fk in fam_keys for j in jds_by_ind_fam[fk] if j["jd_id"] not in seen_jd_ids]
            rng.shuffle(leftover)
            picked_jds.extend(leftover[: 25 - len(picked_jds)])
        picked_jds = picked_jds[:25]
        # Disjoint JD & Job-family split metadata
        for idx, j in enumerate(picked_jds):
            j["jd_split"] = "dev" if idx < 10 else ("val" if idx < 15 else "test")
        jds_by_ind[ind] = picked_jds
        selected_jds.extend(picked_jds)

    # 3. Compute independent TF-IDF similarity matrix over all selected CVs & JDs (Zero H-CAME code!)
    cv_texts = [
        f"{(c['profile'].get('profile') or {}).get('desired_title', '')} {(c['profile'].get('profile') or {}).get('professional_summary', '')} "
        + " ".join(s["skill_name"] for s in c["profile"]["skills"])
        + " " + " ".join(e["position_title"] + " " + e["description"] for e in c["profile"]["work_experiences"])
        for c in selected_cvs
    ]
    jd_texts = [
        f"{j['job_payload']['title']} {j['job_payload']['description']} {j['job_payload']['requirements']}"
        for j in selected_jds
    ]
    vec = TfidfVectorizer(stop_words="english", max_features=12000, ngram_range=(1, 2))
    all_vecs = vec.fit_transform(jd_texts + cv_texts)
    jd_mat = all_vecs[: len(selected_jds)]
    cv_mat = all_vecs[len(selected_jds) :]
    sim_matrix = cosine_similarity(jd_mat, cv_mat)

    cv_idx_map = {c["candidate_id"]: i for i, c in enumerate(selected_cvs)}

    # 4. Pair each JD with 18 CVs -> 300 * 18 = 5,400 pairs!
    # Keep dev-CVs paired mostly inside dev-JDs and test-CVs with test-JDs + cross-eval tracking
    # so we have BOTH strict Unseen-CV-and-Unseen-JD Double Holdout AND all-industry coverage!
    pairs: List[Dict[str, Any]] = []
    adjacent_inds_map = {
        ind: [o for o in INDUSTRIES if o != ind and get_domain_compat(ind, o) >= 0.42]
        for ind in INDUSTRIES
    }
    unrelated_inds_map = {
        ind: [o for o in INDUSTRIES if o != ind and get_domain_compat(ind, o) < 0.40]
        for ind in INDUSTRIES
    }

    for j_idx, jd in enumerate(selected_jds):
        j_ind = jd["macro_industry"]
        same_pool = cvs_pool_by_ind[j_ind]
        # Rank same-industry CVs by TF-IDF similarity to JD to pick 5 top (strong/good) & 5 lower (same-industry hard negatives!)
        ranked_same = sorted(
            same_pool,
            key=lambda c: sim_matrix[j_idx, cv_idx_map[c["candidate_id"]]],
            reverse=True,
        )
        # Prefer matching split when sampling to maximize strict double-holdout test pairs
        same_split_pool = [c for c in ranked_same if c["cv_split"] == jd["jd_split"]]
        other_split_pool = [c for c in ranked_same if c["cv_split"] != jd["jd_split"]]
        ordered_same = same_split_pool + other_split_pool
        tier_a = same_pool[:]
        tier_a_ranked = sorted(same_split_pool if len(same_split_pool) >= 12 else ranked_same,
                               key=lambda c: sim_matrix[j_idx, cv_idx_map[c["candidate_id"]]], reverse=True)
        chosen_pos = tier_a_ranked[:5]
        # Hard same-industry negatives: bottom half / wrong sub-function in same industry
        tail_same = [c for c in tier_a_ranked[len(tier_a_ranked)//2:] if c not in chosen_pos]
        chosen_same_neg = tail_same[:5] if len(tail_same) >= 5 else [c for c in ranked_same[-8:] if c not in chosen_pos][:5]

        # Tier C: Adjacent industry CVs (4)
        adj_inds = adjacent_inds_map[j_ind] or unrelated_inds_map[j_ind]
        adj_pool = [c for a in adj_inds for c in cvs_pool_by_ind[a] if c["cv_split"] == jd["jd_split"]]
        if len(adj_pool) < 4:
            adj_pool = [c for a in adj_inds for c in cvs_pool_by_ind[a]]
        chosen_adj = rng.sample(adj_pool, min(4, len(adj_pool)))

        # Tier D: Cross-industry unrelated negatives (4)
        unrel_pool = [c for u in unrelated_inds_map[j_ind] for c in cvs_pool_by_ind[u] if c["cv_split"] == jd["jd_split"]]
        if len(unrel_pool) < 4:
            unrel_pool = [c for u in unrelated_inds_map[j_ind] for c in cvs_pool_by_ind[u]]
        chosen_unrel = rng.sample(unrel_pool, min(4, len(unrel_pool)))

        sampled_specs = (
            [(c, "TIER_A_SAME_IND_TOP") for c in chosen_pos]
            + [(c, "TIER_B_SAME_IND_HARD_NEG") for c in chosen_same_neg]
            + [(c, "TIER_C_ADJACENT_IND") for c in chosen_adj]
            + [(c, "TIER_D_CROSS_IND_NEG") for c in chosen_unrel]
        )

        # Deduplicate just in case
        seen_cid: Set[str] = set()
        for c, tier_label in sampled_specs:
            if c["candidate_id"] in seen_cid:
                continue
            seen_cid.add(c["candidate_id"])
            c_idx = cv_idx_map[c["candidate_id"]]
            tfidf_sim = float(sim_matrix[j_idx, c_idx])
            oracle = compute_independent_oracle(c, jd, tfidf_sim)

            if jd["jd_split"] == "test" and c["cv_split"] == "test":
                pair_holdout = "DOUBLE_HOLDOUT_TEST"
            elif jd["jd_split"] == "val" and c["cv_split"] == "val":
                pair_holdout = "DOUBLE_HOLDOUT_VAL"
            elif jd["jd_split"] == "dev" and c["cv_split"] == "dev":
                pair_holdout = "DEV_CALIBRATION"
            else:
                pair_holdout = "MIXED_CROSS_SPLIT"

            pairs.append({
                "pair_id": f"{jd['jd_id']}__{c['candidate_id']}",
                "jd_id": jd["jd_id"],
                "candidate_id": c["candidate_id"],
                "macro_industry": j_ind,
                "cv_verified_industry": c["verified_industry"],
                "job_family": jd["job_family"],
                "seniority_band": jd["seniority_band"],
                "sampling_tier": tier_label,
                "completeness_tier": c["completeness_tier"],
                "holdout_split": pair_holdout,
                "oracle": oracle,
            })

    # 5. Leakage Check vs multidomain_15k_dataset.jsonl
    with open(MULTIDOMAIN_15K_JSONL, encoding="utf-8") as f:
        train_rows = [json.loads(ln) for ln in f if ln.strip()]
    train_texts = {r["sentence1"].strip().lower() for r in train_rows} | {r["sentence2"].strip().lower() for r in train_rows}
    train_digests = {hashlib.sha256(t[:300].encode("utf-8")).hexdigest()[:16] for t in train_texts}

    cv_overlap = sum(
        1 for c in selected_cvs
        if c["raw_text_digest"] in train_digests
        or ((c["profile"].get("profile") or {}).get("professional_summary", "")).strip().lower() in train_texts
    )
    jd_overlap = sum(1 for j in selected_jds if j["job_payload"]["description"][:300].strip().lower() in train_texts)

    dataset = {
        "metadata": {
            "track": "TRACK_1A_REAL_PUBLIC_MULTINDUSTRY",
            "data_origin": "Real anonymized CVs (Kaggle Resume.csv parsed from Resume_html) + Real job postings (HuggingFace victor/real-or-fake-fake-jobposting-prediction real_jobs.csv)",
            "provenance_disclosure": "Real public texts deterministically structured via HTML/regex parser + independent non-circular rubric oracle (not human HR panel labels). Zero overlap with synthetic fine-tuning corpus multidomain_15k_dataset.jsonl.",
            "evaluation_date": EVAL_DATE,
            "num_cvs": len(selected_cvs),
            "num_jds": len(selected_jds),
            "num_pairs": len(pairs),
            "num_industries": len(INDUSTRIES),
            "rejected_noisy_cvs": rejected_noisy_cv,
            "leakage_check": {
                "train_corpus_rows": len(train_rows),
                "cv_exact_overlap": cv_overlap,
                "jd_exact_overlap": jd_overlap,
                "zero_leakage_verified": (cv_overlap == 0 and jd_overlap == 0),
            },
        },
        "cvs": {c["candidate_id"]: c for c in selected_cvs},
        "jds": {j["jd_id"]: j for j in selected_jds},
        "pairs": pairs,
    }

    stats = {
        "num_cvs": len(selected_cvs),
        "num_jds": len(selected_jds),
        "num_pairs": len(pairs),
        "industries_cv_counts": dict(collections.Counter(c["verified_industry"] for c in selected_cvs)),
        "industries_jd_counts": dict(collections.Counter(j["macro_industry"] for j in selected_jds)),
        "job_families_per_industry": {
            ind: dict(collections.Counter(j["job_family"] for j in selected_jds if j["macro_industry"] == ind))
            for ind in INDUSTRIES
        },
        "seniority_counts": dict(collections.Counter(j["seniority_band"] for j in selected_jds)),
        "pair_holdout_counts": dict(collections.Counter(p["holdout_split"] for p in pairs)),
        "pair_completeness_counts": dict(collections.Counter(p["completeness_tier"] for p in pairs)),
        "oracle_gate_counts": dict(collections.Counter(p["oracle"]["oracle_gate_status"] for p in pairs)),
        "oracle_grade_counts": dict(collections.Counter(p["oracle"]["oracle_relevance_grade"] for p in pairs)),
        "sampling_tier_counts": dict(collections.Counter(p["sampling_tier"] for p in pairs)),
        "cv_overlap": cv_overlap,
        "jd_overlap": jd_overlap,
    }
    return dataset, stats


def build_track_1b() -> Tuple[Dict[str, Any], Dict[str, Any]]:
    with open(INDEPENDENT_TEST_CSV, encoding="utf-8", errors="replace") as f:
        rows = list(csv.DictReader(f))

    structured = []
    for idx, r in enumerate(rows):
        req_text = r.get("jd_requirements") or ""
        desc_text = r.get("jd_description") or ""
        cand_skills = [s.strip() for s in (r.get("candidate_skills") or "").split(",") if s.strip()]
        jd_skills = extract_lexicon_skills(req_text + "\n" + desc_text)[:6]
        if not jd_skills:
            jd_skills = ["Communication", "Problem Solving"]
        structured.append({
            "pair_id": f"INDTEST-{idx:03d}-{r['jd_id']}-{r['candidate_id']}",
            "jd_id": r["jd_id"],
            "candidate_id": r["candidate_id"],
            "external_relevance_level": int(r["relevance_level"]),
            "external_validator_score": float(r["validator_score"]),
            "evaluation_request": {
                "application_id": f"indtest-{idx:03d}",
                "schema_version": 2,
                "evaluation_date": EVAL_DATE,
                "candidate_profile": {
                    "profile": {
                        "candidate_user_id": r["candidate_id"],
                        "desired_title": "",
                        "professional_summary": r["candidate_summary"],
                    },
                    "skills": [{"skill_name": s, "proficiency_level": "INTERMEDIATE"} for s in cand_skills],
                    "work_experiences": [],
                    "educations": [],
                    "projects": [],
                    "certificates": [],
                    "languages": [],
                },
                "job": {
                    "id": str(r["jd_id"]),
                    "title": r["jd_title"],
                    "description": desc_text,
                    "requirements": req_text,
                    "required_experience_years": 0.0,
                    "experience_level": "MIDDLE",
                    "level_requirement_mode": "ADVISORY",
                    "required_skills": [
                        {"skill_name": s, "is_mandatory": (i < 3), "minimum_years": 0.0}
                        for i, s in enumerate(jd_skills)
                    ],
                    "required_certificates": [],
                    "required_languages": [],
                },
                "weights": {"skills": 40.0, "experience": 30.0, "education": 15.0, "other": 15.0},
            },
        })

    out = {
        "metadata": {
            "track": "TRACK_1B_EXISTING_INDEPENDENT_TEST",
            "source_file": str(INDEPENDENT_TEST_CSV),
            "data_origin": "Real JDs from HuggingFace + pre-existing LLM-generated candidate summaries/skills validated by Gemini",
            "num_pairs": len(structured),
            "unique_jds": len({x["jd_id"] for x in structured}),
        },
        "items": structured,
    }
    stats = {
        "num_pairs": len(structured),
        "unique_jds": len({x["jd_id"] for x in structured}),
        "relevance_counts": dict(collections.Counter(x["external_relevance_level"] for x in structured)),
    }
    return out, stats


def main() -> None:
    DATASET_DIR.mkdir(parents=True, exist_ok=True)
    rng = random.Random(42)

    ds_1a, stats_1a = build_track_1a(rng)
    p_1a = DATASET_DIR / "real_public_benchmark.json"
    with open(p_1a, "w", encoding="utf-8") as f:
        json.dump(ds_1a, f, ensure_ascii=False)

    ds_1b, stats_1b = build_track_1b()
    p_1b = DATASET_DIR / "independent_test_structured.json"
    with open(p_1b, "w", encoding="utf-8") as f:
        json.dump(ds_1b, f, ensure_ascii=False, indent=2)

    manifest = {
        "generated_at_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "track_1a": stats_1a,
        "track_1b": stats_1b,
    }
    p_man = DATASET_DIR / "dataset_manifest.json"
    with open(p_man, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print("Saved datasets to:", DATASET_DIR)
    print(json.dumps(manifest, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
