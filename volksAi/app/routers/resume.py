import asyncio
import datetime
import logging
import os
import re
import tempfile
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, File, UploadFile

from app.ocr.ocr_engine import OcrEngine
from app.ocr.pdf_converter import convert_pdf_to_images
from app.services.llm_gateway import (
    LLMGatewayError,
    get_default_gateway,
    get_role_configs,
    is_valid_api_key,
    output_problem,
    redact_secrets,
    resolve_api_key,
)
from app.services.pdf_text_extractor import (
    is_text_scrambled_or_garbage,
    preprocess_image_for_ocr,
)

router = APIRouter(tags=["Resume"])
logger = logging.getLogger(__name__)

MIN_RESUME_TEXT_CHARS = 120
MAX_RESUME_OCR_PAGES = 5
MAX_LLM_INPUT_CHARS = 16000
MAX_RAW_TEXT_RETURN_CHARS = 30000

SUPPORTED_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
SUPPORTED_TEXT_EXTENSIONS = {".txt", ".md", ".rtf"}
SUPPORTED_DOCX_EXTENSIONS = {".docx"}
SUPPORTED_PDF_EXTENSIONS = {".pdf"}

RESUME_FIELDS: Tuple[str, ...] = (
    "full_name",
    "email",
    "phone",
    "current_location",
    "total_experience_years",
    "current_company",
    "current_role",
    "current_ctc",
    "expected_ctc",
    "notice_period",
    "skills",
    "education",
    "summary",
)

RESUME_TOOL_SCHEMA: Dict[str, Any] = {
    "name": "extract_resume_fields",
    "description": "Extract structured candidate resume fields strictly from the provided resume text. Use null for missing scalar values and [] for missing arrays. Do not hallucinate.",
    "input_schema": {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "full_name": {"type": ["string", "null"]},
            "email": {"type": ["string", "null"]},
            "phone": {"type": ["string", "null"]},
            "current_location": {"type": ["string", "null"]},
            "total_experience_years": {"type": ["number", "null"]},
            "current_company": {"type": ["string", "null"]},
            "current_role": {"type": ["string", "null"]},
            "current_ctc": {"type": ["string", "null"]},
            "expected_ctc": {"type": ["string", "null"]},
            "notice_period": {"type": ["string", "null"]},
            "skills": {"type": "array", "items": {"type": "string"}},
            "education": {"type": "array", "items": {"type": "string"}},
            "summary": {"type": ["string", "null"]},
        },
        "required": list(RESUME_FIELDS),
    },
}

# ─────────────────────────────────────────────────────────────────────────────
# Deterministic Regex & Dictionaries (Zero-AI Local Parser)
# ─────────────────────────────────────────────────────────────────────────────

EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
PHONE_RE = re.compile(
    r"(?:\+?91[\s\-().]?)?[6-9]\d{4}[\s\-]?\d{5}"
    r"|\+?\d{1,3}[\s\-().]?\d{2,4}[\s\-().]?\d{3,4}[\s\-().]?\d{3,4}"
)
URL_RE = re.compile(r"(?:https?://)?(?:www\.)?(?:linkedin\.com|github\.com|gitlab\.com|behance\.net|portfolio)[^\s,;]*|https?://[^\s,;]+", re.I)

EXP_YM_RE = re.compile(
    r"(\d{1,2})\s*(?:years?|yrs?)\s*(?:and\s*)?(\d{1,2})\s*(?:months?|mos?)",
    re.IGNORECASE,
)
EXP_SINGLE_RE = re.compile(
    r"(?:total\s+(?:work\s+)?experience|experience|exp\.?)[\s:\-]*(?:of\s+)?(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)"
    r"|(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:total\s+|relevant\s+|work\s+|rich\s+|hands[\-\s]on\s+)?experience"
    r"|(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b",
    re.IGNORECASE,
)

NOTICE_RE = re.compile(
    r"(?:notice\s*period|np)\s*[:\-]?\s*(immediate(?:\s+joiner)?|serving\s+notice|\d{1,3}\s*(?:days?|months?|weeks?))"
    r"|\b(immediate\s+joiner|available\s+immediately)\b",
    re.IGNORECASE,
)
CTC_RE = re.compile(
    r"(?:current\s*(?:ctc|salary|compensation|package)|cctc)\s*[:\-]?\s*(?:inr|rs\.?|₹)?\s*(\d+(?:\.\d+)?\s*(?:lpa|lakhs?|lacs?|cr|crores?|k(?:\s*pm)?|per\s*annum|p\.a\.|pa|per\s*month|pm))",
    re.IGNORECASE,
)
ECTC_RE = re.compile(
    r"(?:expected\s*(?:ctc|salary|compensation|package)|ectc)\s*[:\-]?\s*(?:inr|rs\.?|₹)?\s*(\d+(?:\.\d+)?\s*(?:lpa|lakhs?|lacs?|cr|crores?|k(?:\s*pm)?|per\s*annum|p\.a\.|pa|per\s*month|pm))",
    re.IGNORECASE,
)

NAME_BLOCKLIST_RE = re.compile(
    r"\b(resume|curriculum|vitae|cv|profile|summary|objective|contact|details|personal|"
    r"education|experience|skills|projects|certifications|declaration|address|email|phone|mobile|mob|tel|call|whatsapp|"
    r"linkedin|github|page|confidential|updated|date|dob|gender|nationality|marital)\b",
    re.IGNORECASE,
)

SECTION_HEADERS: Dict[str, re.Pattern] = {
    "summary": re.compile(
        r"^(?:professional\s+summary|career\s+summary|executive\s+summary|summary|profile\s+summary|profile|career\s+objective|objective|about\s+me|overview)[\s:|\-]*$",
        re.IGNORECASE,
    ),
    "experience": re.compile(
        r"^(?:work\s+experience|professional\s+experience|employment\s+history|career\s+history|experience|employment|work\s+history|relevant\s+experience|job\s+history)[\s:|\-]*$",
        re.IGNORECASE,
    ),
    "skills": re.compile(
        r"^(?:technical\s+skills|core\s+competencies|key\s+skills|skills\s+&\s+competencies|skills\s+and\s+tools|areas?\s+of\s+expertise|skills|expertise|competencies|technologies|tools\s+&\s+technologies|tools)[\s:|\-]*$",
        re.IGNORECASE,
    ),
    "education": re.compile(
        r"^(?:education|educational\s+qualifications?|academic\s+qualifications?|academic\s+background|academics|qualifications?)[\s:|\-]*$",
        re.IGNORECASE,
    ),
    "projects": re.compile(
        r"^(?:projects?|key\s+projects?|major\s+projects?|academic\s+projects?)[\s:|\-]*$",
        re.IGNORECASE,
    ),
    "certifications": re.compile(
        r"^(?:certifications?|licenses?\s*(?:&|and)?\s*certifications?|courses?|training\s*(?:&|and)?\s*certifications?|achievements?|awards?)[\s:|\-]*$",
        re.IGNORECASE,
    ),
    "personal": re.compile(
        r"^(?:personal\s+details?|personal\s+information|additional\s+information|declaration|languages?|interests?|hobbies?)[\s:|\-]*$",
        re.IGNORECASE,
    ),
}

MONTH_MAP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}

DATE_RANGE_RE = re.compile(
    r"(?P<m1>jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\d{1,2})?"
    r"[\s/\-.,']*(?P<y1>(?:19|20)\d{2})"
    r"\s*(?:to|–|—|-|~)\s*"
    r"(?P<present>present|current|till\s+date|date|now|ongoing|"
    r"(?:(?P<m2>jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\d{1,2})[\s/\-.,']*)?(?P<y2>(?:19|20)\d{2}))",
    re.IGNORECASE,
)

INDIAN_LOCATIONS: List[str] = [
    "New Delhi", "Delhi NCR", "Delhi", "Noida", "Greater Noida", "Gurugram", "Gurgaon",
    "Faridabad", "Ghaziabad", "Navi Mumbai", "Mumbai", "Thane", "Bengaluru", "Bangalore",
    "Hyderabad", "Secunderabad", "Pune", "Chennai", "Kolkata", "Ahmedabad", "Gandhinagar",
    "Surat", "Vadodara", "Rajkot", "Jaipur", "Jodhpur", "Udaipur", "Chandigarh", "Mohali",
    "Panchkula", "Ludhiana", "Amritsar", "Lucknow", "Kanpur", "Agra", "Varanasi", "Prayagraj",
    "Indore", "Bhopal", "Gwalior", "Jabalpur", "Kochi", "Ernakulam", "Thiruvananthapuram",
    "Kozhikode", "Coimbatore", "Madurai", "Nagpur", "Nashik", "Aurangabad", "Visakhapatnam",
    "Vijayawada", "Patna", "Ranchi", "Bhubaneswar", "Guwahati", "Dehradun", "Haridwar",
    "Raipur", "Goa", "Panaji", "Mangaluru", "Mysuru", "Hubballi", "Noida Extension",
    "Haryana", "Uttar Pradesh", "Maharashtra", "Karnataka", "Tamil Nadu", "Telangana",
    "Andhra Pradesh", "Gujarat", "Rajasthan", "West Bengal", "Punjab", "Kerala",
    "Madhya Pradesh", "Bihar", "Odisha", "Uttarakhand", "Assam", "Jharkhand", "Chhattisgarh",
    "Himachal Pradesh", "Jammu", "NCR",
]
INDIAN_LOCATIONS_RE = re.compile(
    r"\b(" + "|".join(re.escape(loc) for loc in sorted(INDIAN_LOCATIONS, key=len, reverse=True)) + r")\b",
    re.IGNORECASE,
)

ROLE_KEYWORDS_RE = re.compile(
    r"\b(engineer|manager|developer|analyst|executive|lead|architect|specialist|coordinator|"
    r"consultant|director|officer|supervisor|technician|administrator|admin|assistant|intern|"
    r"associate|head|vp|president|designer|accountant|auditor|recruiter|hr|sales|bdm|"
    r"project\s+manager|site\s+engineer|team\s+leader|operations|procurement|quantity\s+surveyor|"
    r"estimator|draftsman|electrician|mechanic|foreman|clerk|cashier|controller|advisor|planner)\b",
    re.IGNORECASE,
)

EDUCATION_DEGREE_RE = re.compile(
    r"\b(B\.?\s*Tech|M\.?\s*Tech|B\.?\s*E\.?|M\.?\s*E\.?|B\.?\s*Sc|M\.?\s*Sc|B\.?\s*Com|M\.?\s*Com|"
    r"MBA|PGDM|BBA|BCA|MCA|B\.?\s*Arch|M\.?\s*Arch|B\.?\s*Pharm|M\.?\s*Pharm|LL\.?\s*B|LL\.?\s*M|"
    r"Ph\.?\s*D|Diploma|ITI|Polytechnic|CA|CS|ICWA|CMA|Bachelor(?:'s)?|Master(?:'s)?|"
    r"Higher\s+Secondary|Senior\s+Secondary|Class\s*XII|Class\s*X|XII|12th|10th|SSC|HSC|CBSE|ICSE)\b",
    re.IGNORECASE,
)

SKILL_KEYWORDS: List[str] = [
    # Technical / Software
    "Python", "JavaScript", "TypeScript", "Java", "C#", "C++", "Go", "PHP", "SQL",
    "PostgreSQL", "MySQL", "MongoDB", "Redis", "React", "Angular", "Vue", "Next.js",
    "Node.js", "NestJS", "Express", "FastAPI", "Django", "Flask", "Spring Boot",
    "AWS", "Azure", "GCP", "Docker", "Kubernetes", "Git", "Linux", "CI/CD", "REST API",
    "GraphQL", "HTML", "CSS", "Tailwind", "Power BI", "Tableau", "Excel", "MS Excel",
    "MS Office", "Word", "PowerPoint", "SAP", "Tally", "Zoho", "Salesforce", "Jira",
    "Machine Learning", "Data Analysis", "NLP", "OCR", "PaddleOCR", "PyTorch", "TensorFlow",
    # AEC / HVAC / MEP / Data Center / Engineering
    "HVAC", "MEP", "Chiller", "VRV", "VRF", "AHU", "FCU", "Ducting", "BMS", "IBMS",
    "SCADA", "PLC", "AutoCAD", "Revit", "BIM", "Navisworks", "ETAP", "HAP", "Carrier HAP",
    "Electrical", "Mechanical", "Civil", "Plumbing", "Fire Fighting", "FPS", "ELV", "CCTV",
    "Access Control", "Data Center", "UPS", "DG Set", "Transformer", "Switchgear", "LT Panel",
    "HT Panel", "Substation", "Earthing", "BOQ", "Tendering", "Estimation", "Billing",
    "Procurement", "Site Supervision", "Commissioning", "Testing & Commissioning", "T&C",
    "Quality Control", "QA/QC", "Safety", "EHS", "ISO", "Project Management", "Primavera",
    "MS Project", "Quantity Surveying", "Contract Management", "Vendor Management",
    "Facility Management", "O&M", "Preventive Maintenance", "Energy Audit", "Solar",
    # HR / Finance / Sales / Ops
    "Recruitment", "Talent Acquisition", "Onboarding", "Payroll", "HRIS", "HRMS",
    "Employee Relations", "Performance Management", "Compliance", "Labour Law", "Sourcing",
    "Naukri", "LinkedIn Recruiter", "Boolean Search", "Accounting", "GST", "TDS", "Income Tax",
    "Audit", "Financial Analysis", "Budgeting", "Accounts Payable", "Accounts Receivable",
    "Bank Reconciliation", "MIS Reporting", "B2B Sales", "Business Development",
    "Key Account Management", "CRM", "Negotiation", "Lead Generation", "Operations",
    "Supply Chain", "Logistics", "Inventory Management", "Customer Support",
    "Communication", "Leadership", "Stakeholder Management", "Team Management",
]


def _empty_fields() -> Dict[str, Any]:
    return {
        "full_name": None,
        "email": None,
        "phone": None,
        "current_location": None,
        "total_experience_years": None,
        "current_company": None,
        "current_role": None,
        "current_ctc": None,
        "expected_ctc": None,
        "notice_period": None,
        "skills": [],
        "education": [],
        "summary": None,
    }


def _clean_text(text: str) -> str:
    if not text:
        return ""
    text = text.replace("\x00", " ").replace("\u2022", "•").replace("\uf0b7", "•").replace("\u25cf", "•")
    text = re.sub(r"\r\n?", "\n", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _extract_text_from_docx(file_path: Path) -> str:
    from docx import Document

    doc = Document(str(file_path))
    parts: List[str] = []
    for p in doc.paragraphs:
        if p.text and p.text.strip():
            parts.append(p.text.strip())
    for table in doc.tables:
        for row in table.rows:
            row_text = " | ".join(
                cell.text.strip() for cell in row.cells if cell.text and cell.text.strip()
            )
            if row_text:
                parts.append(row_text)
    return _clean_text("\n".join(parts))


def _extract_text_from_pdf_native(file_path: Path) -> Tuple[str, int, List[Tuple[str, float, bool]]]:
    """
    Returns (cleaned_text, page_count, page1_font_spans).
    page1_font_spans holds (text, max_font_size, is_bold) for line-level name prominence detection.
    """
    import fitz

    doc = fitz.open(str(file_path))
    try:
        page_count = len(doc)
        texts: List[str] = []
        page1_lines: List[Tuple[str, float, bool]] = []

        for i in range(page_count):
            page = doc.load_page(i)
            t = page.get_text("text") or ""
            if t.strip():
                texts.append(t.strip())

            if i == 0:
                try:
                    info = page.get_text("dict") or {}
                    for block in info.get("blocks", []):
                        if block.get("type") != 0:
                            continue
                        for line in block.get("lines", []):
                            spans = line.get("spans", [])
                            if not spans:
                                continue
                            line_text = "".join(s.get("text", "") for s in spans).strip()
                            if not line_text:
                                continue
                            max_size = max(float(s.get("size", 0.0)) for s in spans)
                            is_bold = any(
                                (int(s.get("flags", 0)) & 16) != 0
                                or "bold" in str(s.get("font", "")).lower()
                                for s in spans
                            )
                            page1_lines.append((line_text, max_size, is_bold))
                except Exception:
                    pass

        return _clean_text("\n\n".join(texts)), page_count, page1_lines
    finally:
        doc.close()


def _run_ocr_on_images(image_paths: List[Path]) -> Tuple[str, List[str]]:
    warnings: List[str] = []
    if not image_paths:
        return "", warnings

    if not OcrEngine.is_available():
        warnings.append("OCR engine (PaddleOCR/Tesseract) is not available in this environment.")
        return "", warnings

    engine = OcrEngine()
    page_texts: List[str] = []
    for img_path in image_paths:
        try:
            processed_path = preprocess_image_for_ocr(img_path)
            blocks = engine.run(processed_path)
            if not blocks and processed_path != img_path:
                blocks = engine.run(img_path)
            joined = "\n".join(b.text for b in blocks if b.text and b.text.strip())
            if joined.strip():
                page_texts.append(joined.strip())
        except Exception as exc:
            warnings.append(f"OCR failed for {img_path.name}: {redact_secrets(str(exc))[:160]}")
    return _clean_text("\n\n".join(page_texts)), warnings


def _extract_raw_text(
    file_path: Path,
    pages_dir: Path,
    ext: str,
) -> Tuple[str, str, bool, int, List[str], List[Tuple[str, float, bool]]]:
    """
    Returns (raw_text, extraction_method, ocr_used, page_count, warnings, page1_font_spans).
    Fast path first (free/local), OCR fallback only when needed.
    """
    warnings: List[str] = []
    ocr_used = False
    page_count = 0
    page1_spans: List[Tuple[str, float, bool]] = []

    if ext in SUPPORTED_PDF_EXTENSIONS:
        try:
            native_text, page_count, page1_spans = _extract_text_from_pdf_native(file_path)
        except Exception as exc:
            warnings.append(
                f"Failed to read PDF natively (possibly malformed/encrypted): {redact_secrets(str(exc))[:160]}"
            )
            native_text = ""

        needs_ocr = (
            len(native_text) < MIN_RESUME_TEXT_CHARS
            or is_text_scrambled_or_garbage(native_text)
        )
        if not needs_ocr:
            return native_text, "native_pdf", False, page_count, warnings, page1_spans

        if page_count == 0 and not native_text:
            return "", "none", False, 0, warnings, []

        try:
            ocr_used = True
            images = convert_pdf_to_images(file_path, pages_dir, dpi=200)[:MAX_RESUME_OCR_PAGES]
            ocr_text, ocr_warnings = _run_ocr_on_images(images)
            warnings.extend(ocr_warnings)
            combined = ocr_text if len(ocr_text) >= len(native_text) else native_text
            if combined:
                method = "ocr" if combined == ocr_text else "native_pdf"
                return combined, method, True, page_count, warnings, page1_spans
            return "", "none", True, page_count, warnings, page1_spans
        except Exception as exc:
            warnings.append(f"PDF OCR fallback failed: {redact_secrets(str(exc))[:160]}")
            return native_text, "native_pdf" if native_text else "none", True, page_count, warnings, page1_spans

    if ext in SUPPORTED_DOCX_EXTENSIONS:
        try:
            text = _extract_text_from_docx(file_path)
            if len(text) < MIN_RESUME_TEXT_CHARS:
                warnings.append("Extracted DOCX text is very short; verify fields manually.")
            return text, "docx" if text else "none", False, 1, warnings, []
        except Exception as exc:
            warnings.append(f"Failed to read DOCX file: {redact_secrets(str(exc))[:160]}")
            return "", "none", False, 0, warnings, []

    if ext in SUPPORTED_IMAGE_EXTENSIONS:
        ocr_text, ocr_warnings = _run_ocr_on_images([file_path])
        warnings.extend(ocr_warnings)
        return ocr_text, "ocr" if ocr_text else "none", True, 1, warnings, []

    if ext in SUPPORTED_TEXT_EXTENSIONS:
        try:
            raw_bytes = file_path.read_bytes()
            try:
                text = raw_bytes.decode("utf-8")
            except UnicodeDecodeError:
                text = raw_bytes.decode("latin-1", errors="ignore")
            return _clean_text(text), "plain_text" if text.strip() else "none", False, 1, warnings, []
        except Exception as exc:
            warnings.append(f"Failed to read text file: {redact_secrets(str(exc))[:160]}")
            return "", "none", False, 0, warnings, []

    warnings.append(
        f"Unsupported file extension '{ext or 'none'}'. Supported: PDF, DOCX, TXT, PNG, JPG, WEBP."
    )
    return "", "none", False, 0, warnings, []


# ─────────────────────────────────────────────────────────────────────────────
# Smart Section-Aware Local Resume Parser
# ─────────────────────────────────────────────────────────────────────────────

def _segment_sections(text: str) -> Dict[str, List[str]]:
    sections: Dict[str, List[str]] = {"header": []}
    current = "header"
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        cleaned_heading = re.sub(r"^[\s•*\-–—\d.]+", "", line).strip().rstrip(":").strip()
        matched_section: Optional[str] = None
        if 2 <= len(cleaned_heading) <= 45 and len(cleaned_heading.split()) <= 4:
            for sec_name, pat in SECTION_HEADERS.items():
                if pat.match(cleaned_heading):
                    matched_section = sec_name
                    break
        if matched_section:
            current = matched_section
            sections.setdefault(current, [])
            continue
        sections.setdefault(current, []).append(line)
    return sections


def _is_plausible_name(line: str) -> bool:
    if not line:
        return False
    cleaned = line.strip("•|,-: ")
    if len(cleaned) < 3 or len(cleaned) > 48:
        return False
    if "@" in cleaned or "http" in cleaned.lower() or "www." in cleaned.lower():
        return False
    if re.search(r"\d", cleaned):
        return False
    if NAME_BLOCKLIST_RE.search(cleaned):
        return False
    if INDIAN_LOCATIONS_RE.fullmatch(cleaned):
        return False
    if ROLE_KEYWORDS_RE.search(cleaned):
        return False
    words = cleaned.split()
    if not (1 <= len(words) <= 4):
        return False
    if not all(re.match(r"^[A-Za-z][A-Za-z.'\-]*$", w) for w in words):
        return False
    return True


def _extract_full_name(
    header_lines: List[str],
    page1_spans: List[Tuple[str, float, bool]],
    filename: str,
) -> Tuple[Optional[str], str]:
    # 1. Best signal: prominent font size / bold line on page 1 of a PDF
    candidates: List[Tuple[float, str]] = []
    for text, size, is_bold in page1_spans[:18]:
        if _is_plausible_name(text):
            score = size + (2.5 if is_bold else 0.0) + (1.0 if len(text.split()) >= 2 else -1.5)
            candidates.append((score, text.strip("•|,-: ")))
    if candidates:
        candidates.sort(key=lambda x: x[0], reverse=True)
        return candidates[0][1].title() if candidates[0][1].isupper() else candidates[0][1], "high"

    # 2. Next best: top header lines (non-contact, non-URL, non-role)
    for line in header_lines[:6]:
        if _is_plausible_name(line):
            cleaned = line.strip("•|,-: ")
            if len(cleaned.split()) >= 2:
                return cleaned.title() if cleaned.isupper() else cleaned, "medium"

    # 3. Last resort: filename heuristic
    if filename:
        cleaned = re.sub(r"\.(pdf|docx?|txt|png|jpe?g|webp)$", "", filename, flags=re.I)
        cleaned = re.sub(r"[_\-]+", " ", cleaned)
        cleaned = re.sub(r"\b(cv|resume|profile|updated|final|latest|\d{4})\b", "", cleaned, flags=re.I).strip()
        if _is_plausible_name(cleaned) and len(cleaned.split()) >= 2:
            return cleaned.title(), "low"

    return None, "missing"


def _parse_month_num(token: Optional[str], default: int) -> int:
    if not token:
        return default
    t = token.strip().lower()
    if t.isdigit():
        m = int(t)
        return m if 1 <= m <= 12 else default
    return MONTH_MAP.get(t, default)


def _compute_experience_from_ranges(exp_lines: List[str]) -> Optional[float]:
    now = datetime.date.today()
    current_ym = now.year * 12 + now.month
    intervals: List[Tuple[int, int]] = []

    for line in exp_lines:
        for m in DATE_RANGE_RE.finditer(line):
            try:
                y1 = int(m.group("y1"))
                m1 = _parse_month_num(m.group("m1"), 1)
                start = y1 * 12 + m1
                if m.group("present") and not m.group("y2"):
                    end = current_ym
                else:
                    y2 = int(m.group("y2"))
                    m2 = _parse_month_num(m.group("m2"), 12)
                    end = min(y2 * 12 + m2, current_ym)
                if 1975 * 12 <= start <= end <= current_ym + 1 and (end - start) <= 45 * 12:
                    intervals.append((start, max(start + 1, end)))
            except (TypeError, ValueError):
                continue

    if not intervals:
        return None

    # Merge overlapping date intervals so concurrent roles aren't double-counted
    intervals.sort()
    merged: List[Tuple[int, int]] = [intervals[0]]
    for s, e in intervals[1:]:
        ps, pe = merged[-1]
        if s <= pe:
            merged[-1] = (ps, max(pe, e))
        else:
            merged.append((s, e))

    total_months = sum(e - s for s, e in merged)
    if total_months <= 0:
        return None
    return round(total_months / 12.0, 1)


def _extract_current_role_and_company(
    exp_lines: List[str],
    header_lines: List[str],
) -> Tuple[Optional[str], Optional[str], str, str]:
    role: Optional[str] = None
    company: Optional[str] = None
    role_conf = "missing"
    comp_conf = "missing"

    # Strip date ranges helper
    def strip_dates(s: str) -> str:
        s = DATE_RANGE_RE.sub("", s)
        s = re.sub(r"\(\s*\)", "", s)
        return s.strip(" |•—–-:,")

    # Inspect the top few non-bullet lines of the Experience section
    top_exp = [ln for ln in exp_lines[:10] if not ln.startswith(("•", "-", "*"))]
    if not top_exp:
        top_exp = exp_lines[:6]

    for line in top_exp[:5]:
        cleaned = strip_dates(line)
        if not cleaned or len(cleaned) < 3:
            continue

        # Pattern 1: "Role at Company"
        m_at = re.match(r"^(.{3,55}?)\s+(?:at|@)\s+(.{2,65})$", cleaned, re.I)
        if m_at:
            left, right = m_at.group(1).strip(), m_at.group(2).strip()
            if not role:
                role, role_conf = left, "high"
            if not company:
                company, comp_conf = right, "high"
            break

        # Pattern 2: "A | B" or "A — B" or "A - B"
        parts = [p.strip() for p in re.split(r"\s*(?:\||—|–|\s-\s)\s*", cleaned) if p.strip()]
        if len(parts) >= 2:
            a, b = parts[0], parts[1]
            # Drop trailing city names if 3 parts
            if INDIAN_LOCATIONS_RE.fullmatch(b) and len(parts) >= 3:
                b = parts[2]
            if ROLE_KEYWORDS_RE.search(a) and not ROLE_KEYWORDS_RE.search(b):
                role, company = a, b
                role_conf, comp_conf = "medium", "medium"
                break
            if ROLE_KEYWORDS_RE.search(b) and not ROLE_KEYWORDS_RE.search(a):
                company, role = a, b
                role_conf, comp_conf = "medium", "medium"
                break

        # Single-line role / company fallback across consecutive lines
        if ROLE_KEYWORDS_RE.search(cleaned) and not role and len(cleaned) <= 70:
            role, role_conf = cleaned, "medium"
        elif role and not company and len(cleaned) <= 70 and not re.search(r"\d{5,}|@", cleaned):
            if not INDIAN_LOCATIONS_RE.fullmatch(cleaned):
                company, comp_conf = cleaned, "high" if any(DATE_RANGE_RE.search(l) for l in top_exp[:3]) else "medium"
                break

    # Fallback: check headline in header (line right below name)
    if not role:
        for line in header_lines[1:5]:
            if "@" in line or re.search(r"\d{6,}", line) or URL_RE.search(line):
                continue
            if ROLE_KEYWORDS_RE.search(line) and len(line) <= 70:
                role, role_conf = line.strip("•|,-: "), "low"
                break

    return role, company, role_conf, comp_conf


def _extract_skills(skills_lines: List[str], full_text: str) -> Tuple[List[str], str]:
    found: List[str] = []
    seen: set[str] = set()

    def add_skill(raw: str) -> None:
        s = raw.strip(" •*-\t:;,.")
        if not s or len(s) < 2 or len(s) > 42:
            return
        if re.match(r"^\d+$", s) or "@" in s or "http" in s.lower():
            return
        key = s.lower()
        if key not in seen:
            seen.add(key)
            found.append(s)

    # 1. Delimited items from dedicated Skills section
    # Join lines inside Skills section carefully (preserving category lines like "Languages: ...")
    merged_skill_lines: List[str] = []
    for raw in skills_lines:
        ln = raw.strip()
        if not ln:
            continue
        is_category = bool(re.match(r"^[A-Za-z &/]{2,28}:\s*", ln))
        if merged_skill_lines and not is_category and not merged_skill_lines[-1].rstrip().endswith((",", ";", "|", "•")):
            merged_skill_lines[-1] = f"{merged_skill_lines[-1]} {ln}"
        else:
            merged_skill_lines.append(ln)

    from_section = 0
    for line in merged_skill_lines:
        # Remove category prefixes like "Languages: Python, SQL"
        line = re.sub(r"^[A-Za-z &/]{2,28}:\s*", "", line)
        # Preserve compound slash-skills like CI/CD, AI/ML, AR/VR, HTML/CSS, QA/QC, UI/UX
        parts = re.split(r"[,|;•\u2022]|\s+/\s+", line)
        for p in parts:
            # Also split unbalanced multi-item parens minimally, skip pure stopwords
            cleaned_p = re.sub(r"\s+", " ", p).strip(" •*-\t:;,.()")
            if cleaned_p.lower() in ("and", "or", "etc", "with", "using", "tools", "skills"):
                continue
            before = len(found)
            add_skill(cleaned_p)
            if len(found) > before:
                from_section += 1

    # 2. Keyword scan across entire text (catches skills mentioned in Experience/Summary)
    for kw in SKILL_KEYWORDS:
        pat = r"(?<![A-Za-z0-9])" + re.escape(kw) + r"(?![A-Za-z0-9])"
        if re.search(pat, full_text, re.IGNORECASE):
            add_skill(kw)

    if not found:
        return [], "missing"
    conf = "high" if from_section >= 3 else "medium"
    return found[:30], conf


def _extract_education(edu_lines: List[str], full_text: str) -> Tuple[List[str], str]:
    entries: List[str] = []
    seen: set[str] = set()

    source = edu_lines if edu_lines else full_text.splitlines()
    for i, line in enumerate(source):
        if EDUCATION_DEGREE_RE.search(line):
            parts = [line.strip("•*-\t ")]
            if edu_lines:
                # Look ahead up to 2 short lines for institution / university / year / CGPA
                for offset in (1, 2):
                    if i + offset >= len(edu_lines):
                        break
                    nxt = edu_lines[i + offset].strip("•*-\t ")
                    if not nxt or EDUCATION_DEGREE_RE.search(nxt) or len(nxt) > 95:
                        break
                    if re.search(
                        r"\b(university|institute|college|school|academy|iit|nit|dtu|bits|vit|srm|amity|manav|ggsipu|expected|graduated|cgpa|gpa|%|19\d{2}|20\d{2})\b",
                        nxt,
                        re.I,
                    ):
                        parts.append(nxt)
            entry = " — ".join(parts)[:200]
            key = entry.lower()
            if key not in seen:
                seen.add(key)
                entries.append(entry)
            if len(entries) >= 5:
                break

    if not entries:
        return [], "missing"
    return entries, "high" if edu_lines else "medium"


def _extract_summary(
    summary_lines: List[str],
    role: Optional[str],
    exp_years: Optional[float],
    skills: List[str],
) -> Tuple[Optional[str], str]:
    if summary_lines:
        joined = " ".join(ln.strip("•*- ") for ln in summary_lines).strip()
        sentences = re.split(r"(?<=[.!?])\s+", joined)
        concise = " ".join(sentences[:3]).strip()
        if len(concise) > 420:
            concise = concise[:417].rsplit(" ", 1)[0] + "..."
        if len(concise) >= 20:
            return concise, "high"

    # Deterministic 1-line fallback summary from extracted facts
    parts: List[str] = []
    if role:
        parts.append(role)
    if exp_years is not None and exp_years > 0:
        parts.append(f"with {exp_years:g} yrs experience")
    if skills:
        parts.append(f"skilled in {', '.join(skills[:4])}")
    if parts:
        return " ".join(parts) + ".", "low"
    return None, "missing"


def _local_smart_extract(
    text: str,
    filename: str,
    page1_spans: List[Tuple[str, float, bool]],
) -> Tuple[Dict[str, Any], Dict[str, str]]:
    fields = _empty_fields()
    confidence: Dict[str, str] = {k: "missing" for k in RESUME_FIELDS}

    if not text:
        return fields, confidence

    # Remove URLs before scanning name/location/phone so links don't pollute them
    text_no_urls = URL_RE.sub(" ", text)
    sections = _segment_sections(text_no_urls)
    header_lines = sections.get("header", [])
    exp_lines = sections.get("experience", [])
    skills_lines = sections.get("skills", [])
    edu_lines = sections.get("education", [])
    summary_lines = sections.get("summary", [])

    # 1. Full Name
    name, name_conf = _extract_full_name(header_lines, page1_spans, filename)
    fields["full_name"] = name
    confidence["full_name"] = name_conf

    # 2. Email
    email_match = EMAIL_RE.search(text)
    if email_match:
        fields["email"] = email_match.group(0).strip().lower()
        confidence["email"] = "high"

    # 3. Phone
    for pm in PHONE_RE.finditer(text_no_urls):
        candidate_phone = pm.group(0).strip()
        digits = re.sub(r"\D", "", candidate_phone)
        if 10 <= len(digits) <= 13:
            fields["phone"] = re.sub(r"[^\d+]", "", candidate_phone)
            confidence["phone"] = "high"
            break

    # 4. Current Location (prefer header / personal details first)
    loc_search_text = "\n".join(header_lines + sections.get("personal", [])[:8])
    loc_match = INDIAN_LOCATIONS_RE.search(loc_search_text)
    if loc_match:
        fields["current_location"] = loc_match.group(1)
        confidence["current_location"] = "high"
    else:
        loc_fallback = INDIAN_LOCATIONS_RE.search(text_no_urls[:1200])
        if loc_fallback:
            fields["current_location"] = loc_fallback.group(1)
            confidence["current_location"] = "medium"

    # 5. Total Experience (explicit mention first, else merged date ranges)
    ym_match = EXP_YM_RE.search(text_no_urls)
    if ym_match:
        yrs = int(ym_match.group(1))
        mos = int(ym_match.group(2))
        val = round(yrs + min(mos, 11) / 12.0, 1)
        if 0 <= val <= 55:
            fields["total_experience_years"] = val
            confidence["total_experience_years"] = "high"
    else:
        exp_match = EXP_SINGLE_RE.search(text_no_urls)
        if exp_match:
            raw_exp = exp_match.group(1) or exp_match.group(2) or exp_match.group(3)
            try:
                val = float(raw_exp)
                if 0 <= val <= 55:
                    fields["total_experience_years"] = round(val, 1)
                    confidence["total_experience_years"] = (
                        "high" if (exp_match.group(1) or exp_match.group(2)) else "medium"
                    )
            except ValueError:
                pass

    if fields["total_experience_years"] is None and exp_lines:
        span_years = _compute_experience_from_ranges(exp_lines)
        if span_years is not None:
            fields["total_experience_years"] = span_years
            confidence["total_experience_years"] = "medium"

    # 6. Current Company & Current Role
    role, company, role_conf, comp_conf = _extract_current_role_and_company(exp_lines, header_lines)
    fields["current_role"] = role
    fields["current_company"] = company
    confidence["current_role"] = role_conf
    confidence["current_company"] = comp_conf

    # 7. Notice Period, Current CTC, Expected CTC
    notice_match = NOTICE_RE.search(text_no_urls)
    if notice_match:
        val = notice_match.group(1) or notice_match.group(2)
        fields["notice_period"] = re.sub(r"\s+", " ", val).strip().title()
        confidence["notice_period"] = "high"

    ctc_match = CTC_RE.search(text_no_urls)
    if ctc_match:
        fields["current_ctc"] = re.sub(r"\s+", " ", ctc_match.group(1)).strip()
        confidence["current_ctc"] = "high"

    ectc_match = ECTC_RE.search(text_no_urls)
    if ectc_match:
        fields["expected_ctc"] = re.sub(r"\s+", " ", ectc_match.group(1)).strip()
        confidence["expected_ctc"] = "high"

    # 8. Skills
    skills, skills_conf = _extract_skills(skills_lines, text_no_urls)
    fields["skills"] = skills
    confidence["skills"] = skills_conf

    # 9. Education
    education, edu_conf = _extract_education(edu_lines, text_no_urls)
    fields["education"] = education
    confidence["education"] = edu_conf

    # 10. Summary
    summary, sum_conf = _extract_summary(
        summary_lines,
        fields["current_role"],
        fields["total_experience_years"],
        fields["skills"],
    )
    fields["summary"] = summary
    confidence["summary"] = sum_conf

    return fields, confidence


def _normalize_fields(raw: Dict[str, Any]) -> Dict[str, Any]:
    out = _empty_fields()
    for key in RESUME_FIELDS:
        val = raw.get(key)
        if key in ("skills", "education"):
            if isinstance(val, list):
                out[key] = [str(item).strip() for item in val if str(item).strip()]
            elif isinstance(val, str) and val.strip():
                out[key] = [s.strip() for s in val.split(",") if s.strip()]
            else:
                out[key] = []
        elif key == "total_experience_years":
            if val is None or val == "":
                out[key] = None
            else:
                try:
                    num = float(val)
                    out[key] = round(num, 1) if 0 <= num <= 60 else None
                except (TypeError, ValueError):
                    out[key] = None
        else:
            if val is None:
                out[key] = None
            else:
                s = str(val).strip()
                out[key] = s if s and s.lower() not in ("null", "none", "n/a", "na", "unknown") else None
    return out


def _extract_structured_with_llm(text: str) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    api_key = resolve_api_key()
    if not is_valid_api_key(api_key):
        return None, "ANTHROPIC_API_KEY not configured; used local parser."

    cfg = get_role_configs()["role1"]
    gateway = get_default_gateway()
    clipped = text[:MAX_LLM_INPUT_CHARS]

    system_prompt = (
        "You are an accurate HR resume parser. Extract ONLY facts explicitly present in the resume text. "
        "Return structured data via the extract_resume_fields tool. "
        "Use null for any missing scalar field and [] for empty arrays. Never invent values."
    )

    try:
        response = gateway.call_messages(
            role="role1",
            api_key=api_key,
            model=cfg.model,
            max_tokens=max(cfg.max_tokens, 1200),
            timeout=cfg.timeout,
            max_retries=1,
            stage_name="resume_extract",
            use_replay=False,
            system=system_prompt,
            tools=[RESUME_TOOL_SCHEMA],
            tool_choice={"type": "tool", "name": "extract_resume_fields"},
            messages=[
                {
                    "role": "user",
                    "content": f"Extract structured fields from this resume text:\n\n{clipped}",
                }
            ],
        )

        tool_input: Any = None
        for block in getattr(response, "content", []) or []:
            if getattr(block, "type", None) == "tool_use" and getattr(block, "name", None) == "extract_resume_fields":
                tool_input = getattr(block, "input", None)
                break

        problem = output_problem(response, tool_input)
        if problem is not None:
            return None, f"LLM returned unusable output ({problem}); used local parser."

        return _normalize_fields(tool_input), None
    except LLMGatewayError as exc:
        return None, f"LLM gateway error ({exc.code}): {redact_secrets(exc.message)[:160]}"
    except Exception as exc:
        return None, f"LLM extraction failed: {redact_secrets(str(exc))[:160]}"


def _missing_fields_from_confidence(confidence: Dict[str, str]) -> List[str]:
    return [k for k in RESUME_FIELDS if confidence.get(k, "missing") == "missing"]


def _process_resume_file(file_path: Path, pages_dir: Path, filename: str, content_len: int) -> Dict[str, Any]:
    if content_len == 0:
        fields = _empty_fields()
        confidence = {k: "missing" for k in RESUME_FIELDS}
        return {
            "status": "failed",
            "filename": filename,
            "extraction_method": "none",
            "ocr_used": False,
            "llm_used": False,
            "page_count": 0,
            "raw_text": "",
            "fields": fields,
            "field_confidence": confidence,
            "missing_fields": list(RESUME_FIELDS),
            "warnings": ["Uploaded file is empty (0 bytes)."],
        }

    ext = Path(filename).suffix.lower()
    raw_text, extraction_method, ocr_used, page_count, warnings, page1_spans = _extract_raw_text(
        file_path, pages_dir, ext
    )

    if not raw_text:
        fields = _empty_fields()
        confidence = {k: "missing" for k in RESUME_FIELDS}
        return {
            "status": "failed",
            "filename": filename,
            "extraction_method": extraction_method,
            "ocr_used": ocr_used,
            "llm_used": False,
            "page_count": page_count,
            "raw_text": "",
            "fields": fields,
            "field_confidence": confidence,
            "missing_fields": list(RESUME_FIELDS),
            "warnings": warnings or ["No readable text could be extracted from the resume."],
        }

    # Opt-in LLM ONLY (OFF by default — 100% local deterministic parsing)
    use_llm = os.getenv("USE_LLM_FOR_RESUME", "false").strip().lower() == "true"
    llm_used = False
    if use_llm:
        llm_fields, llm_warning = _extract_structured_with_llm(raw_text)
        if llm_warning:
            warnings.append(llm_warning)
        if llm_fields is not None:
            fields = llm_fields
            confidence = {
                k: (
                    "missing"
                    if (fields[k] is None or fields[k] == "" or (isinstance(fields[k], list) and len(fields[k]) == 0))
                    else ("medium" if ocr_used else "high")
                )
                for k in RESUME_FIELDS
            }
            llm_used = True
        else:
            fields, confidence = _local_smart_extract(raw_text, filename, page1_spans)
    else:
        fields, confidence = _local_smart_extract(raw_text, filename, page1_spans)

    missing = _missing_fields_from_confidence(confidence)
    populated_count = len(RESUME_FIELDS) - len(missing)
    status_value = "success" if populated_count >= 5 else "partial"

    return {
        "status": status_value,
        "filename": filename,
        "extraction_method": extraction_method,
        "ocr_used": ocr_used,
        "llm_used": llm_used,
        "page_count": page_count,
        "raw_text": raw_text[:MAX_RAW_TEXT_RETURN_CHARS],
        "fields": fields,
        "field_confidence": confidence,
        "missing_fields": missing,
        "warnings": warnings,
    }


@router.post("/resume/extract")
async def extract_resume_endpoint(file: UploadFile = File(...)) -> Dict[str, Any]:
    """
    Extract structured candidate information from an uploaded resume (PDF, DOCX, TXT, or image).
    1. Fast path: PyMuPDF native text (+ font spans) / python-docx / plain text (free, local).
    2. Fallback: PaddleOCR (with Tesseract fallback) via existing OcrEngine when text is empty/scrambled.
    3. Structured field mapping: 100% local section-aware parser (no external AI API calls).
       Optional Claude extraction is strictly behind USE_LLM_FOR_RESUME=true (default: false).
    """
    filename = Path(file.filename or "resume.pdf").name
    ext = Path(filename).suffix.lower() or ".bin"
    job_id = f"resume_{uuid.uuid4().hex[:12]}"

    contents = await file.read()
    with tempfile.TemporaryDirectory(prefix=f"{job_id}_") as temp_dir:
        temp_dir_path = Path(temp_dir)
        temp_file_path = temp_dir_path / f"input{ext}"
        temp_file_path.write_bytes(contents)

        return await asyncio.to_thread(
            _process_resume_file,
            temp_file_path,
            temp_dir_path / "pages",
            filename,
            len(contents),
        )
