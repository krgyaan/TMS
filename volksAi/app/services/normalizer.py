import re
from dataclasses import dataclass
from datetime import datetime
from typing import Optional, List, Any, Tuple

# Standard regex patterns
CURRENCY_CLEAN_RE = re.compile(r'[^\d\.]')
NUMBER_RE = re.compile(r'\b\d+\b')
FLOAT_RE = re.compile(r'\b\d+\.\d+|\b\d+\b')

DEFAULT_KNOWN_MODES = [
    "bg", "dd", "online", "rtgs", "neft", 
    "demand draft", "bank guarantee", "fdr", "fixed deposit"
]

def parse_money(val: Any) -> Optional[float]:
    """
    Cleans currency strings (e.g. Rs. 1,50,000/-) and extracts float value.
    Handles Lakh / Crore multipliers commonly found in Indian tenders.
    """
    if val is None or val == "Not Found" or val == "":
        return None
    val_str = str(val).lower().strip()
    
    multiplier = 1.0
    if re.search(r'\b(?:lakh|lakhs|lac|lacs)\b', val_str):
        multiplier = 100000.0
    elif re.search(r'\b(?:crore|crores|cr)\b', val_str):
        multiplier = 10000000.0
        
    # Remove standard prefix abbreviations and common OCR misreads (e.g. ks., re., *, F, E, rs., inr)
    val_str = re.sub(r'\b(?:rs|inr|re|ks|rupees|rupee)\b\.?[:\-]?\s*', '', val_str)
    val_str = re.sub(r'^[₹*FE]\s*', '', val_str)
    
    cleaned = CURRENCY_CLEAN_RE.sub("", val_str)
    if cleaned:
        cleaned = cleaned.strip('.')
        if cleaned:
            try:
                return float(cleaned) * multiplier
            except ValueError:
                pass
            
    m = re.search(r'\d+(\.\d+)?', val_str)
    if m:
        try:
            return float(m.group(0)) * multiplier
        except ValueError:
            pass
    return None

def parse_int(val: Any) -> Optional[int]:
    """
    Extracts the first valid integer from a string value.
    """
    if val is None or val == "Not Found" or val == "":
        return None
    val_str = str(val)
    m = NUMBER_RE.search(val_str)
    if m:
        try:
            return int(m.group(0))
        except ValueError:
            pass
    return None

def parse_float(val: Any) -> Optional[float]:
    """
    Extracts the first valid float from a string value.
    """
    if val is None or val == "Not Found" or val == "":
        return None
    val_str = str(val)
    m = FLOAT_RE.search(val_str)
    if m:
        try:
            return float(m.group(0))
        except ValueError:
            pass
    return None

def parse_yes_no(val: Optional[str], keywords: List[str]) -> str:
    """
    Returns 'Yes' if any of the keywords are present in the text value, else 'No'.
    """
    if not val:
        return "No"
    val_lower = val.lower()
    if any(kw.lower() in val_lower for kw in keywords):
        return "Yes"
    return "No"

def parse_bool(val: Any) -> Optional[bool]:
    """
    Parses boolean inputs safely, converting Yes/No/True/False to Python bool.
    """
    if val is None or val == "" or val == "Not Found":
        return None
    val_str = str(val).lower().strip()
    if val_str in ["yes", "true", "1", "y", "inclusive"]:
        return True
    if val_str in ["no", "false", "0", "n", "exclusive"]:
        return False
    return None

def parse_datetime(val: Any) -> Optional[datetime]:
    """
    Parses date or datetime strings into ISO-standard Python datetime objects.
    """
    if val is None or val == "Not Found" or val == "":
        return None
    val_str = str(val).strip()
    
    formats = [
        "%d/%m/%Y %I:%M %p",
        "%d-%m-%Y %H:%M:%S",
        "%d/%m/%Y %H:%M:%S",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
        "%Y-%m-%dT%H:%M:%S"
    ]
    for fmt in formats:
        try:
            return datetime.strptime(val_str, fmt)
        except ValueError:
            continue
            
    # Regex fallback for standard DD-MM-YYYY or DD/MM/YYYY
    date_match = re.search(r'\b(\d{2})[-/\.](\d{2})[-/\.](\d{4})\b', val_str)
    if date_match:
        try:
            day, month, year = map(int, date_match.groups())
            return datetime(year, month, day)
        except ValueError:
            pass
            
    return None

def normalize_text(val: Any) -> Optional[str]:
    """
    Cleans up redundant whitespaces, tab indents, and newlines from OCR text block.
    """
    if val is None or val == "Not Found" or val == "":
        return None
    val_str = str(val).strip()
    return re.sub(r'\s+', ' ', val_str)

def split_multi_value_field(val: Optional[str], known_modes: Optional[List[str]] = None) -> Optional[List[str]]:
    """
    Splits transactional sentences or comma-separated lists into an array of normalized uppercase modes.
    """
    if not val or val == "Not Found":
        return None
    
    if known_modes is None:
        known_modes = DEFAULT_KNOWN_MODES
        
    val_lower = val.lower()
    found_modes = []
    
    for mode in known_modes:
        # Match using word boundaries where applicable to prevent partial substring hits
        pattern = rf"\b{re.escape(mode.lower())}\b"
        if re.search(pattern, val_lower):
            normalized_mode = mode.upper()
            if normalized_mode == "DEMAND DRAFT":
                normalized_mode = "DD"
            elif normalized_mode == "BANK GUARANTEE":
                normalized_mode = "BG"
            if normalized_mode not in found_modes:
                found_modes.append(normalized_mode)
                
    return found_modes if found_modes else [val.strip()]

def parse_address_components(address: Optional[str]) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    """
    Splits a full address string into line 1, line 2, and extracts the pincode.
    """
    if not address or address == "Not Found":
        return None, None, None
        
    parts = [p.strip() for p in address.split(",") if p.strip()]
    addr_line_1 = parts[0] if len(parts) >= 1 else None
    addr_line_2 = parts[1] if len(parts) >= 2 else None
    
    pin_match = re.search(r'\b\d{6}\b', address)
    pincode = pin_match.group(0) if pin_match else None
    
    return addr_line_1, addr_line_2, pincode

def detect_tender_type(criteria: Optional[str], guess: Optional[str]) -> str:
    """
    Classifies tender category based on keywords.
    """
    text_to_check = f"{criteria or ''} {guess or ''}".lower()
    if any(k in text_to_check for k in ["manpower", "service", "outsourcing", "consultancy"]):
        return "Service"
    if any(k in text_to_check for k in ["supply", "oem", "equipment", "goods", "hardware"]):
        return "Goods"
    return "Universal/Unknown"

def derive_presence_flag(val: Any) -> str:
    """
    Returns 'Yes' if a value exists and is not null/empty/not found/zero, else 'No'.
    """
    if val is None or val == "" or val == "Not Found" or val in (0, 0.0, "0", "0.0", "0.00", "₹0.00", "Nil", "NIL", "nil", "NA", "N/A", "None", "false", "False", False):
        return "No"
    return "Yes"


# ─────────────────────────────────────────────────────────────────────────────
# Workstream C: Strict Indian-Tender Normalizers & Sanity Bounds
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class NormalizationResult:
    value: Any = None
    display: Optional[str] = None
    status: str = "ok"  # ok | exempt | not_applicable | missing | rejected
    reason: Optional[str] = None  # parse_error | out_of_bounds
    warning: Optional[str] = None
    days: Optional[int] = None


_EXEMPT_TOKENS = frozenset({"nil", "exempt", "exempted", "waived", "zero", "free"})
_MISSING_TOKENS = frozenset({"na", "n/a", "not disclosed", "not_disclosed", "not found", "undisclosed", "none", "null", ""})
_NOT_APPLICABLE_TOKENS = frozenset({"nil", "no ld", "no prs", "not applicable", "not_applicable", "n/a", "na"})

_INR_WARNING_THRESHOLD = 1e10   # ₹1,000 Cr
_INR_HARD_MAX = 1e12            # ₹1 Lakh Cr


def normalize_inr(
    val: Any,
    *,
    allow_zero: bool = False,
    field_name: Optional[str] = None,
) -> NormalizationResult:
    """
    Normalize Indian currency amounts (Rs./INR/₹, Indian comma grouping,
    K/L/Cr multipliers) with strict word boundary on K (never matches kW/kVA/kWh/kg/km)
    and sanity bounds (warning > 1e10, hard reject > 1e12).
    """
    if val is None:
        return NormalizationResult(value=None, display=None, status="missing")

    raw = str(val).strip()
    lower = raw.lower()
    if lower in _MISSING_TOKENS:
        return NormalizationResult(value=None, display=None, status="missing")
    if lower in _EXEMPT_TOKENS:
        return NormalizationResult(value=0.0, display="Nil", status="exempt")

    # Determine multiplier with strict boundaries
    multiplier = 1.0
    if re.search(r"\b(?:crore|crores|cr)\b", lower):
        multiplier = 10_000_000.0
    elif re.search(r"\b(?:lakh|lakhs|lac|lacs|l)\b", lower):
        multiplier = 100_000.0
    elif re.search(r"(?:^|[\d\s])k\b(?![a-z])", lower):
        # Matches "50K" or "50 k" ONLY when not followed by letters (excludes kW, kVA, kWh, kg, km, kV)
        multiplier = 1_000.0

    # Strip currency symbols, suffixes, and commas
    cleaned = re.sub(r"\b(?:rs|inr|re|rupees|rupee)\b\.?[:\-]?\s*", "", lower)
    cleaned = re.sub(r"[₹,]", "", cleaned)
    cleaned = re.sub(r"/-", "", cleaned)

    m = re.search(r"(-?\d+(?:\.\d+)?)", cleaned)
    if not m:
        return NormalizationResult(value=None, display=None, status="rejected", reason="parse_error")

    try:
        num = float(m.group(1)) * multiplier
    except ValueError:
        return NormalizationResult(value=None, display=None, status="rejected", reason="parse_error")

    if num < 0 or (num == 0.0 and not allow_zero) or num > _INR_HARD_MAX:
        return NormalizationResult(value=None, display=None, status="rejected", reason="out_of_bounds")

    warning = "HIGH_VALUE_ABOVE_1000CR" if num > _INR_WARNING_THRESHOLD else None
    return NormalizationResult(
        value=num,
        display=f"₹{num:,.2f}" if num % 1 else f"₹{int(num):,}",
        status="ok",
        warning=warning,
    )


def normalize_percentage(
    val: Any,
    *,
    field_name: Optional[str] = None,
) -> NormalizationResult:
    """
    Normalize percentage values, preserving LD rate units (per week / per day / per month),
    handling Nil/No LD/Not Applicable as not_applicable, and enforcing field-aware bounds.
    """
    if val is None:
        return NormalizationResult(value=None, display=None, status="missing")

    raw = str(val).strip()
    lower = raw.lower()
    if lower in _NOT_APPLICABLE_TOKENS:
        if lower in ("na", "n/a") and field_name and "ld" not in field_name.lower():
            return NormalizationResult(value=None, display=None, status="missing")
        return NormalizationResult(value=None, display="Not Applicable", status="not_applicable")
    if lower in _MISSING_TOKENS:
        return NormalizationResult(value=None, display=None, status="missing")

    m = re.search(r"(-?\d+(?:\.\d+)?)\s*(?:%|percent|pct)?", lower)
    if not m:
        return NormalizationResult(value=None, display=None, status="rejected", reason="parse_error")

    try:
        pct = float(m.group(1))
    except ValueError:
        return NormalizationResult(value=None, display=None, status="rejected", reason="parse_error")

    fname = (field_name or "").lower()
    if "max_ld" in fname or "maxld" in fname or "pbg_percentage" in fname or "pbgpercentage" in fname or "sd_percentage" in fname or "sdpercentage" in fname:
        ok = 0.0 < pct <= 25.0
    elif "ld_percentage" in fname or fname == "ldpercentage":
        ok = 0.0 < pct <= 5.0
    else:
        ok = 0.0 <= pct <= 100.0

    if not ok:
        return NormalizationResult(value=None, display=None, status="rejected", reason="out_of_bounds")

    unit_match = re.search(r"\bper\s+(week|day|month|annum|year)\b", lower)
    pct_str = f"{pct:g}%"
    display = f"{pct_str} per {unit_match.group(1)}" if unit_match else pct_str
    return NormalizationResult(value=pct, display=display, status="ok")


def normalize_duration(val: Any) -> NormalizationResult:
    """
    Normalize duration strings while keeping canonical display text (e.g. '12 Months')
    separate from approximate integer days (1..3650). Preserves 'Inclusive (SITC Scope)'.
    """
    if val is None:
        return NormalizationResult(value=None, display=None, status="missing")

    raw = str(val).strip()
    lower = raw.lower()
    if lower in _MISSING_TOKENS:
        return NormalizationResult(value=None, display=None, status="missing")
    if "inclusive" in lower and "sitc" in lower:
        return NormalizationResult(value="Inclusive (SITC Scope)", display="Inclusive (SITC Scope)", status="ok", days=None)
    if lower in ("not applicable", "not_applicable"):
        return NormalizationResult(value=None, display="Not Applicable", status="not_applicable")

    # Strip trailing trigger phrases (e.g. 'from LOA', 'from the date of PO', 'after LOA/PO')
    cleaned = re.sub(r"\s+(?:from|after|within|of)\s+(?:the\s+date\s+of\s+)?(?:loa|po|purchase\s+order|award|contract|receipt).*$", "", lower).strip()
    m = re.search(r"(-?\d+)\s*(days?|weeks?|months?|years?|yrs?)\b", cleaned)
    if not m:
        return NormalizationResult(value=None, display=None, status="rejected", reason="parse_error")

    qty = int(m.group(1))
    unit_raw = m.group(2)
    if unit_raw.startswith("day"):
        unit_canon = "Day" if qty == 1 else "Days"
        days = qty
    elif unit_raw.startswith("week"):
        unit_canon = "Week" if qty == 1 else "Weeks"
        days = qty * 7
    elif unit_raw.startswith("month"):
        unit_canon = "Month" if qty == 1 else "Months"
        days = qty * 30
    else:
        unit_canon = "Year" if qty == 1 else "Years"
        days = qty * 365

    if days < 1 or days > 3650:
        return NormalizationResult(value=None, display=None, status="rejected", reason="out_of_bounds")

    display = f"{qty} {unit_canon}"
    return NormalizationResult(value=display, display=display, status="ok", days=days)


_MONTH_MAP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6,
    "jul": 7, "july": 7, "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}


def normalize_date(val: Any) -> NormalizationResult:
    """
    Normalize Indian tender dates with dayfirst=True on ambiguous DD/MM/YYYY
    and enforce 2000 <= year <= 2040.
    """
    if val is None:
        return NormalizationResult(value=None, display=None, status="missing")

    raw = str(val).strip()
    lower = raw.lower()
    if lower in _MISSING_TOKENS:
        return NormalizationResult(value=None, display=None, status="missing")

    dt: Optional[datetime] = None

    # 1. ISO YYYY-MM-DD (unambiguous 4-digit year first)
    m_iso = re.match(r"^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$", raw)
    if m_iso:
        try:
            dt = datetime(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
        except ValueError:
            return NormalizationResult(value=None, display=None, status="rejected", reason="parse_error")

    # 2. Indian DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (dayfirst=True enforced)
    if dt is None:
        m_dmy = re.search(r"\b(\d{1,2})[/\-\.](\d{1,2})[/\-\.](\d{4})\b", raw)
        if m_dmy:
            try:
                dt = datetime(int(m_dmy.group(3)), int(m_dmy.group(2)), int(m_dmy.group(1)))
            except ValueError:
                return NormalizationResult(value=None, display=None, status="rejected", reason="parse_error")

    # 3. Named month: e.g. '15 Aug 2026', '15th August, 2026'
    if dt is None:
        m_txt = re.search(r"\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})\b", raw)
        if m_txt:
            mon = _MONTH_MAP.get(m_txt.group(2).lower())
            if mon is None:
                return NormalizationResult(value=None, display=None, status="rejected", reason="parse_error")
            try:
                dt = datetime(int(m_txt.group(3)), mon, int(m_txt.group(1)))
            except ValueError:
                return NormalizationResult(value=None, display=None, status="rejected", reason="parse_error")

    if dt is None:
        return NormalizationResult(value=None, display=None, status="rejected", reason="parse_error")

    if not (2000 <= dt.year <= 2040):
        return NormalizationResult(value=None, display=None, status="rejected", reason="out_of_bounds")

    iso = dt.strftime("%Y-%m-%d")
    return NormalizationResult(value=iso, display=iso, status="ok")
