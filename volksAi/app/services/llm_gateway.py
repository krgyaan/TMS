"""
Unified Anthropic Claude LLM Gateway for VolksAI (Workstream A — Reliability).

All Claude API calls (startup validation + Roles 1, 2, 3, 4) route through this
module so that:
  - Every SDK client is constructed with explicit timeout and max_retries=0
    (preventing hidden SDK retry stacking).
  - Per-role model/timeout/max_tokens/retry settings are centralized without
    changing any existing model defaults.
  - All errors map to stable error codes (401, 403, 404, 413, 429, 5xx,
    timeout, truncation, circuit_open, not_configured).
  - Secrets are redacted from all error payloads and logs; only an 8-char
    SHA-256 fingerprint of the API key is ever logged or exposed.
  - A thread-safe circuit breaker opens after repeated auth (401/403) or
    model (404) errors to fail fast without hammering Anthropic.
  - Startup validation checks both API key validity and all configured role
    models via the Anthropic Models API (client.models.list()).
"""
from __future__ import annotations

import hashlib
import logging
import os
import re
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional

logger = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────────────
# Stable Error Codes
# ─────────────────────────────────────────────────────────────────────────────

class ErrorCode:
    AUTH_ERROR = "LLM_AUTH_ERROR"                 # HTTP 401
    PERMISSION_DENIED = "LLM_PERMISSION_DENIED"   # HTTP 403
    MODEL_NOT_FOUND = "LLM_MODEL_NOT_FOUND"       # HTTP 404
    PAYLOAD_TOO_LARGE = "LLM_PAYLOAD_TOO_LARGE"   # HTTP 413
    RATE_LIMITED = "LLM_RATE_LIMITED"             # HTTP 429
    SERVER_ERROR = "LLM_SERVER_ERROR"             # HTTP 5xx / connection error
    TIMEOUT = "LLM_TIMEOUT"                       # HTTP 408 / APITimeoutError / budget
    TRUNCATED = "LLM_TRUNCATED"                   # stop_reason == "max_tokens"
    NOT_CONFIGURED = "LLM_NOT_CONFIGURED"         # Missing or placeholder API key
    CIRCUIT_OPEN = "LLM_CIRCUIT_OPEN"             # Circuit breaker open
    API_ERROR = "LLM_API_ERROR"                   # Other 4xx / unknown API error
    MALFORMED_OUTPUT = "LLM_MALFORMED_OUTPUT"     # No usable tool output
    INSUFFICIENT_CREDITS = "LLM_INSUFFICIENT_CREDITS"  # HTTP 400 billing/credit exhausted
    REFUSED = "LLM_REFUSED"                       # HTTP 200, stop_reason == "refusal"
    SCHEMA_FAILED = "LLM_SCHEMA_FAILED"           # HTTP 200, stop_reason == "schema_enforcement_failed"


_PLACEHOLDER_PATTERNS = (
    "your_claude_api_key_here",
    "your_anthropic_api_key_here",
    "your_key_here",
    "your_claude",
    "placeholder",
    "xxx",
)

_SECRET_PATTERNS = (
    re.compile(r"sk-ant-[a-zA-Z0-9_\-]+"),
    re.compile(r"(?i)(Bearer\s+)[a-zA-Z0-9_\-\.]+"),
    re.compile(r"(?i)(x-api-key[\"']?\s*[:=]\s*[\"']?)[a-zA-Z0-9_\-]+"),
)


def redact_secrets(text: str) -> str:
    """Redact API keys and bearer tokens from any error or log string."""
    if not text:
        return ""
    sanitized = str(text)
    sanitized = _SECRET_PATTERNS[0].sub("[REDACTED]", sanitized)
    sanitized = _SECRET_PATTERNS[1].sub(r"\1[REDACTED]", sanitized)
    sanitized = _SECRET_PATTERNS[2].sub(r"\1[REDACTED]", sanitized)
    return sanitized


def is_valid_api_key(api_key: Optional[str]) -> bool:
    """Return True iff api_key is non-empty and not a known placeholder."""
    if not api_key:
        return False
    cleaned = api_key.strip()
    if not cleaned:
        return False
    lower = cleaned.lower()
    return not any(p in lower for p in _PLACEHOLDER_PATTERNS)


def key_fingerprint(api_key: Optional[str]) -> Optional[str]:
    """Return an 8-char SHA-256 hex fingerprint of the key, never the raw key."""
    if not api_key or not api_key.strip():
        return None
    return hashlib.sha256(api_key.strip().encode("utf-8")).hexdigest()[:8]


def is_strict_output_checks_enabled() -> bool:
    return os.getenv("LLM_STRICT_OUTPUT_CHECKS", "false").lower() == "true"


def output_problem(response: Any, tool_input: Any) -> Optional[str]:
    """Error code if a tool response cannot be trusted, else None."""
    if getattr(response, "stop_reason", None) == "max_tokens":
        return ErrorCode.TRUNCATED
    if not isinstance(tool_input, dict):
        return ErrorCode.MALFORMED_OUTPUT
    return None


def output_error(code: str) -> Dict[str, Any]:
    """Error dict for a bad model output, shaped like LLMGatewayError.to_dict()."""
    return LLMGatewayError(
        code=code,
        error_type="bad_output",
        message="Claude output was truncated or malformed; values discarded",
    ).to_dict()


# Model families that return HTTP 400 for tool_choice "tool" / "any".
_NO_FORCED_TOOL_MODELS = (
    "sonnet-5-5", "sonnet-5-6", "opus-5-5", "opus-5-6",
    "fable-5-1", "fable-5-2", "mythos-5-1", "mythos-5-2",
)
# Model families that accept output_config.effort (Haiku 4.5 and Sonnet 4.5 return 400).
_EFFORT_MODELS = ("sonnet-5", "opus-5", "haiku-5", "fable-5", "mythos-5")


def supports_effort(model: Optional[str]) -> bool:
    return any(tag in (model or "").lower() for tag in _EFFORT_MODELS)


def adapt_request_for_model(create_kwargs: Dict[str, Any]) -> Dict[str, Any]:
    """
    Return request kwargs the target model accepts, so a role's model can be
    changed by env var alone:
      - forced tool_choice -> "auto" plus an instruction naming the tool
      - thinking "between_tools" is dropped on every model except Sonnet 5.5
    The input dict is not modified.
    """
    kwargs = dict(create_kwargs)
    model = str(kwargs.get("model") or "").lower()

    thinking = kwargs.get("thinking")
    if isinstance(thinking, dict) and thinking.get("type") == "between_tools" and "sonnet-5-5" not in model:
        kwargs.pop("thinking")

    choice = kwargs.get("tool_choice")
    if (
        isinstance(choice, dict)
        and choice.get("type") in ("tool", "any")
        and any(tag in model for tag in _NO_FORCED_TOOL_MODELS)
    ):
        kwargs["tool_choice"] = {**{k: v for k, v in choice.items() if k != "name"}, "type": "auto"}
        target = f"the `{choice['name']}` tool" if choice.get("name") else "one of the provided tools"
        instruction = {"type": "text", "text": f"Return your answer only by calling {target}. Do not answer in plain text."}
        system = kwargs.get("system") or []
        if isinstance(system, str):
            system = [{"type": "text", "text": system}]
        # Appended last so the cached system prefix stays byte-identical.
        kwargs["system"] = [*system, instruction]
    return kwargs


def response_error(response: Any, *, tool_call_expected: bool = False) -> Optional[LLMGatewayError]:
    """Error for an HTTP 200 response that holds no usable answer, else None."""
    stop_reason = getattr(response, "stop_reason", None)
    if stop_reason == "refusal":
        category = getattr(getattr(response, "stop_details", None), "category", None)
        return LLMGatewayError(
            code=ErrorCode.REFUSED,
            error_type="refused",
            status=200,
            message="Claude declined the request (safety classifier)",
            detail=f"category={category}",
        )
    if stop_reason == "schema_enforcement_failed":
        return LLMGatewayError(
            code=ErrorCode.SCHEMA_FAILED,
            error_type="schema_failed",
            status=200,
            message="Claude output did not match the tool schema",
            retryable=True,
        )
    if tool_call_expected and stop_reason == "end_turn":
        return LLMGatewayError(
            code=ErrorCode.MALFORMED_OUTPUT,
            error_type="bad_output",
            status=200,
            message="Claude answered without calling the required tool",
            retryable=True,
        )
    return None


def parse_retry_after_seconds(exc: Exception) -> Optional[float]:
    """
    Return the `retry-after` delay (seconds) from a 429 response, else None.
    Only the delta-seconds form is read; anything else falls back to backoff.
    The SDK runs with max_retries=0, so the gateway has to honor this itself.
    """
    if getattr(exc, "status_code", None) != 429:
        return None
    headers = getattr(getattr(exc, "response", None), "headers", None)
    if headers is None:
        return None
    try:
        seconds = float(headers.get("retry-after"))
    except (TypeError, ValueError):
        return None
    return seconds if 0 <= seconds < float("inf") else None


def resolve_api_key(explicit_key: Optional[str] = None) -> str:
    """Resolve the Anthropic API key from explicit arg or environment."""
    return (
        (explicit_key or "").strip()
        or os.getenv("ANTHROPIC_API_KEY", "").strip()
        or os.getenv("LLM_API_KEY", "").strip()
    )


# ─────────────────────────────────────────────────────────────────────────────
# Structured Gateway Error & Classification
# ─────────────────────────────────────────────────────────────────────────────

class LLMGatewayError(Exception):
    """Canonical error raised by LLMGateway with stable error code and metadata."""

    def __init__(
        self,
        *,
        code: str,
        error_type: str,
        message: str,
        status: Optional[int] = None,
        detail: str = "",
        exc_class: str = "LLMGatewayError",
        retryable: bool = False,
        trips_circuit_breaker: bool = False,
    ) -> None:
        self.code = code
        self.error_type = error_type
        self.status = status
        self.message = redact_secrets(message)
        self.detail = redact_secrets(detail)[:250]
        self.exc_class = exc_class
        self.retryable = retryable
        self.trips_circuit_breaker = trips_circuit_breaker
        super().__init__(f"[{self.code}] {self.message}")

    def to_dict(self) -> Dict[str, Any]:
        """Backwards-compatible error dict (preserves existing keys + adds 'code')."""
        return {
            "status": self.status,
            "type": self.error_type,
            "code": self.code,
            "message": self.message,
            "detail": self.detail,
            "class": self.exc_class,
        }


def classify_error(exc: Exception) -> LLMGatewayError:
    """Classify any Anthropic SDK / network exception into an LLMGatewayError."""
    if isinstance(exc, LLMGatewayError):
        return exc

    status_code = getattr(exc, "status_code", None)
    err_str = str(exc)
    err_lower = err_str.lower()
    exc_cls = type(exc).__name__
    cls_lower = exc_cls.lower()

    if status_code == 401 or "authenticationerror" in cls_lower or "invalid x-api-key" in err_lower:
        return LLMGatewayError(
            code=ErrorCode.AUTH_ERROR,
            error_type="auth_error",
            status=status_code or 401,
            message="Anthropic API key rejected (401 Unauthorized)",
            detail=err_str,
            exc_class=exc_cls,
            retryable=False,
            trips_circuit_breaker=True,
        )

    if status_code == 403 or "permissiondenied" in cls_lower:
        return LLMGatewayError(
            code=ErrorCode.PERMISSION_DENIED,
            error_type="permission_denied",
            status=status_code or 403,
            message="Anthropic API permission denied (403 Forbidden)",
            detail=err_str,
            exc_class=exc_cls,
            retryable=False,
            trips_circuit_breaker=True,
        )

    if status_code == 404 or "notfounderror" in cls_lower or "not_found_error" in err_lower:
        return LLMGatewayError(
            code=ErrorCode.MODEL_NOT_FOUND,
            error_type="model_not_found",
            status=status_code or 404,
            message="Anthropic model or resource not found (404)",
            detail=err_str,
            exc_class=exc_cls,
            retryable=False,
            trips_circuit_breaker=True,
        )

    if (
        status_code == 413
        or "requesttoolarge" in cls_lower
        or "payloadtoolarge" in cls_lower
        or "request_too_large" in err_lower
    ):
        return LLMGatewayError(
            code=ErrorCode.PAYLOAD_TOO_LARGE,
            error_type="payload_too_large",
            status=status_code or 413,
            message="Anthropic request payload too large (413)",
            detail=err_str,
            exc_class=exc_cls,
            retryable=False,
            trips_circuit_breaker=False,
        )

    if status_code == 429 or "ratelimit" in cls_lower or "rate_limit" in err_lower or "rate limit" in err_lower:
        return LLMGatewayError(
            code=ErrorCode.RATE_LIMITED,
            error_type="rate_limited",
            status=status_code or 429,
            message="Anthropic rate limit exceeded (429)",
            detail=err_str,
            exc_class=exc_cls,
            retryable=True,
            trips_circuit_breaker=False,
        )

    if (
        status_code == 408
        or "timeout" in cls_lower
        or "timeout" in err_lower
        or isinstance(exc, TimeoutError)
    ):
        return LLMGatewayError(
            code=ErrorCode.TIMEOUT,
            error_type="timeout",
            status=status_code or 408,
            message="Anthropic request timed out",
            detail=err_str,
            exc_class=exc_cls,
            retryable=True,
            trips_circuit_breaker=False,
        )

    if (
        (isinstance(status_code, int) and status_code >= 500)
        or "internalservererror" in cls_lower
        or "apiconnectionerror" in cls_lower
        or "overloaded" in err_lower
    ):
        return LLMGatewayError(
            code=ErrorCode.SERVER_ERROR,
            error_type="server_error",
            status=status_code or 500,
            message=f"Anthropic server error ({status_code or exc_cls})",
            detail=err_str,
            exc_class=exc_cls,
            retryable=True,
            trips_circuit_breaker=False,
        )

    if (
        "credit balance is too low" in err_lower
        or "insufficient credit" in err_lower
        or "insufficient_credits" in err_lower
    ):
        return LLMGatewayError(
            code=ErrorCode.INSUFFICIENT_CREDITS,
            error_type="insufficient_credits",
            status=status_code or 400,
            message="Anthropic API credit balance is too low (400 billing error); top up credits in Plans & Billing",
            detail=err_str,
            exc_class=exc_cls,
            retryable=False,
            trips_circuit_breaker=True,
        )

    return LLMGatewayError(
        code=ErrorCode.API_ERROR,
        error_type="api_error",
        status=status_code,
        message=f"Anthropic call failed ({exc_cls}: {status_code or 'no status'})",
        detail=err_str,
        exc_class=exc_cls,
        retryable=False,
        trips_circuit_breaker=False,
    )


# ─────────────────────────────────────────────────────────────────────────────
# Per-Role Configuration (preserves existing defaults verbatim)
# ─────────────────────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class RoleConfig:
    role: str
    model: str
    timeout: float
    max_tokens: int
    max_retries: int
    backoff_base: float


def get_role_configs() -> Dict[str, RoleConfig]:
    """Return current per-role configurations from environment with original defaults."""
    return {
        "role1": RoleConfig(
            role="role1",
            model=os.getenv("ANTHROPIC_ROLE1_MODEL", "claude-haiku-4-5-20251001"),
            timeout=float(os.getenv("ANTHROPIC_ROLE1_TIMEOUT_S", "25.0")),
            max_tokens=int(os.getenv("ANTHROPIC_ROLE1_MAX_TOKENS", "600")),
            max_retries=int(os.getenv("ANTHROPIC_ROLE1_MAX_RETRIES", "3")),
            backoff_base=0.5,
        ),
        "role2": RoleConfig(
            role="role2",
            model=os.getenv("ANTHROPIC_ROLE2_MODEL", os.getenv("ANTHROPIC_MODEL", "claude-sonnet-5-5")),
            timeout=float(os.getenv("ANTHROPIC_ROLE2_TIMEOUT_S", "25.0")),
            max_tokens=int(os.getenv("ANTHROPIC_ROLE2_MAX_TOKENS", "4000")),
            max_retries=int(os.getenv("ANTHROPIC_ROLE2_MAX_RETRIES", "2")),
            backoff_base=0.5,
        ),
        "role3": RoleConfig(
            role="role3",
            model=os.getenv("ANTHROPIC_ROLE3_MODEL", "claude-sonnet-5"),
            timeout=float(os.getenv("ANTHROPIC_ROLE3_TIMEOUT_S", "180.0")),
            max_tokens=int(os.getenv("ANTHROPIC_ROLE3_MAX_TOKENS", "16000")),
            max_retries=int(os.getenv("ANTHROPIC_ROLE3_MAX_RETRIES", "2")),
            backoff_base=1.0,
        ),
        "role4": RoleConfig(
            role="role4",
            model=os.getenv("ANTHROPIC_ROLE4_MODEL", "claude-sonnet-5"),
            timeout=float(os.getenv("ANTHROPIC_ROLE4_TIMEOUT_S", "180.0")),
            max_tokens=int(os.getenv("ANTHROPIC_ROLE4_MAX_TOKENS", "16000")),
            max_retries=int(os.getenv("ANTHROPIC_ROLE4_MAX_RETRIES", "2")),
            backoff_base=1.0,
        ),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Thread-Safe Circuit Breaker (auth / model errors)
# ─────────────────────────────────────────────────────────────────────────────

class _BreakerSlot:
    """Internal state for one circuit-breaker scope (global auth or per-model)."""

    def __init__(self) -> None:
        self.consecutive_failures: int = 0
        self.state: str = "closed"  # closed | open | half_open
        self.opened_at: Optional[float] = None
        self.last_trip_code: Optional[str] = None

    def effective_state(self, cooldown_seconds: float) -> str:
        if (
            self.state == "open"
            and self.opened_at is not None
            and (time.monotonic() - self.opened_at) >= cooldown_seconds
        ):
            return "half_open"
        return self.state

    def allow(self, cooldown_seconds: float) -> bool:
        if self.state == "closed":
            return True
        if self.state == "open" and self.opened_at is not None:
            if (time.monotonic() - self.opened_at) >= cooldown_seconds:
                self.state = "half_open"
                return True
            return False
        return True

    def record_success(self) -> None:
        self.consecutive_failures = 0
        self.state = "closed"
        self.opened_at = None
        self.last_trip_code = None

    def record_failure(self, code: str, threshold: int, cooldown_seconds: float, scope_label: str) -> None:
        self.consecutive_failures += 1
        self.last_trip_code = code
        if self.consecutive_failures >= threshold:
            if self.state != "open":
                logger.error(
                    "[LLM_CIRCUIT] Circuit breaker OPEN (%s) after %d consecutive errors (last_code=%s, cooldown=%.1fs)",
                    scope_label,
                    self.consecutive_failures,
                    code,
                    cooldown_seconds,
                )
            self.state = "open"
            self.opened_at = time.monotonic()


class CircuitBreaker:
    """
    Two-tier thread-safe circuit breaker:
      - Global (process-wide) scope for LLM_AUTH_ERROR (401) and LLM_PERMISSION_DENIED (403).
      - Per-model scope for LLM_MODEL_NOT_FOUND (404), so a missing model on Role 2/3/4
        cannot trip Role 1.
    """

    def __init__(
        self,
        failure_threshold: Optional[int] = None,
        cooldown_seconds: Optional[float] = None,
    ) -> None:
        self.failure_threshold = (
            failure_threshold
            if failure_threshold is not None
            else int(os.getenv("LLM_CIRCUIT_BREAKER_THRESHOLD", "3"))
        )
        self.cooldown_seconds = (
            cooldown_seconds
            if cooldown_seconds is not None
            else float(os.getenv("LLM_CIRCUIT_BREAKER_COOLDOWN_SEC", "60.0"))
        )
        self._lock = threading.Lock()
        self._global = _BreakerSlot()
        self._by_model: Dict[str, _BreakerSlot] = {}

    @property
    def state(self) -> str:
        with self._lock:
            return self._global.effective_state(self.cooldown_seconds)

    def state_for_model(self, model: Optional[str]) -> str:
        with self._lock:
            g_state = self._global.effective_state(self.cooldown_seconds)
            if g_state != "closed":
                return g_state
            if model and model in self._by_model:
                return self._by_model[model].effective_state(self.cooldown_seconds)
            return "closed"

    def model_states(self) -> Dict[str, str]:
        with self._lock:
            return {
                m: slot.effective_state(self.cooldown_seconds)
                for m, slot in self._by_model.items()
            }

    @property
    def consecutive_failures(self) -> int:
        with self._lock:
            return self._global.consecutive_failures

    def allow_request(self, model: Optional[str] = None) -> bool:
        with self._lock:
            if not self._global.allow(self.cooldown_seconds):
                return False
            if model and model in self._by_model:
                return self._by_model[model].allow(self.cooldown_seconds)
            return True

    def record_success(self, model: Optional[str] = None) -> None:
        with self._lock:
            self._global.record_success()
            if model and model in self._by_model:
                self._by_model[model].record_success()

    def record_failure(self, err: LLMGatewayError, model: Optional[str] = None) -> None:
        if not err.trips_circuit_breaker:
            return
        with self._lock:
            if err.code == ErrorCode.MODEL_NOT_FOUND:
                key = model or "_unknown_model"
                slot = self._by_model.setdefault(key, _BreakerSlot())
                slot.record_failure(
                    err.code, self.failure_threshold, self.cooldown_seconds, f"model={key}"
                )
            else:
                self._global.record_failure(
                    err.code, self.failure_threshold, self.cooldown_seconds, "global_auth"
                )

    def reset(self) -> None:
        with self._lock:
            self._global.record_success()
            self._by_model.clear()


# ─────────────────────────────────────────────────────────────────────────────
# Single LLM Gateway
# ─────────────────────────────────────────────────────────────────────────────

class LLMGateway:
    """Single entry point for all Anthropic Claude API interactions."""

    def __init__(self, circuit_breaker: Optional[CircuitBreaker] = None) -> None:
        self.circuit_breaker = circuit_breaker or CircuitBreaker()
        self.last_error_code: Optional[str] = None
        self.last_error: Optional[Dict[str, Any]] = None

    def build_client(self, *, api_key: str, timeout: float) -> Any:
        """Construct an Anthropic client with explicit timeout and SDK max_retries=0."""
        import anthropic

        return anthropic.Anthropic(
            api_key=api_key,
            timeout=float(timeout),
            max_retries=0,
        )

    def call_messages(
        self,
        *,
        role: str,
        api_key: Optional[str] = None,
        client: Optional[Any] = None,
        timeout: Optional[float] = None,
        max_retries: Optional[int] = None,
        backoff_base: Optional[float] = None,
        time_budget_remaining_fn: Optional[Callable[[], float]] = None,
        abort_event: Optional[threading.Event] = None,
        stage_name: Optional[str] = None,
        use_replay: bool = True,
        **create_kwargs: Any,
    ) -> Any:
        """
        Execute a Claude messages.create call with centralized retries,
        explicit timeouts, circuit breaker, secret redaction, and replay support.
        """
        target_model = create_kwargs.get("model")
        requested_choice = (create_kwargs.get("tool_choice") or {}).get("type")
        create_kwargs = adapt_request_for_model(create_kwargs)
        # Only when a forced call became "auto": the API no longer guarantees a call.
        tool_call_expected = requested_choice != (create_kwargs.get("tool_choice") or {}).get("type")
        if not self.circuit_breaker.allow_request(model=target_model):
            cb_err = LLMGatewayError(
                code=ErrorCode.CIRCUIT_OPEN,
                error_type="circuit_open",
                status=503,
                message="LLM circuit breaker is open due to repeated auth/model errors",
                detail=f"Circuit breaker open (model={target_model}); skipping Anthropic call",
                exc_class="CircuitBreakerOpen",
                retryable=False,
                trips_circuit_breaker=False,
            )
            self.last_error_code = cb_err.code
            self.last_error = cb_err.to_dict()
            logger.error(
                "[LLM_GATEWAY] role=%s model=%s code=%s circuit_state=%s msg=%s",
                role,
                target_model,
                cb_err.code,
                self.circuit_breaker.state_for_model(target_model),
                cb_err.message,
            )
            raise cb_err

        role_cfgs = get_role_configs()
        rcfg = role_cfgs.get(role)

        resolved_timeout = (
            float(timeout)
            if timeout is not None
            else (rcfg.timeout if rcfg else 25.0)
        )
        resolved_max_retries = (
            int(max_retries)
            if max_retries is not None
            else (rcfg.max_retries if rcfg else 2)
        )
        resolved_backoff = (
            float(backoff_base)
            if backoff_base is not None
            else (rcfg.backoff_base if rcfg else 0.5)
        )

        if client is None:
            resolved_key = resolve_api_key(api_key)
            if not is_valid_api_key(resolved_key):
                not_cfg_err = LLMGatewayError(
                    code=ErrorCode.NOT_CONFIGURED,
                    error_type="not_configured",
                    status=None,
                    message="ANTHROPIC_API_KEY is not configured or is a placeholder",
                    detail="Missing or placeholder API key",
                    exc_class="RuntimeError",
                    retryable=False,
                    trips_circuit_breaker=False,
                )
                self.last_error_code = not_cfg_err.code
                self.last_error = not_cfg_err.to_dict()
                logger.error("[LLM_GATEWAY] role=%s code=%s msg=%s", role, not_cfg_err.code, not_cfg_err.message)
                raise not_cfg_err
            active_client = self.build_client(api_key=resolved_key, timeout=resolved_timeout)
        else:
            active_client = client

        from app.core.timing import call_anthropic_with_replay, stage_timer

        attempts = max(1, resolved_max_retries)
        for attempt in range(attempts):
            if abort_event is not None and abort_event.is_set():
                abort_err = LLMGatewayError(
                    code=ErrorCode.API_ERROR,
                    error_type="aborted",
                    status=None,
                    message="LLM call aborted before dispatch",
                    detail="abort_event set",
                    exc_class="AbortedError",
                    retryable=False,
                )
                raise abort_err

            try:
                if stage_name:
                    with stage_timer(stage_name):
                        response = (
                            call_anthropic_with_replay(active_client.messages.create, **create_kwargs)
                            if use_replay
                            else active_client.messages.create(**create_kwargs)
                        )
                else:
                    response = (
                        call_anthropic_with_replay(active_client.messages.create, **create_kwargs)
                        if use_replay
                        else active_client.messages.create(**create_kwargs)
                    )

                self.circuit_breaker.record_success(model=target_model)
                unusable = response_error(response, tool_call_expected=tool_call_expected)
                if unusable is not None:
                    raise unusable
                stop_reason = getattr(response, "stop_reason", None)
                if stop_reason == "max_tokens":
                    self.last_error_code = ErrorCode.TRUNCATED
                    logger.warning(
                        "[LLM_GATEWAY] role=%s code=%s model=%s max_tokens=%s stop_reason=max_tokens",
                        role,
                        ErrorCode.TRUNCATED,
                        create_kwargs.get("model"),
                        create_kwargs.get("max_tokens"),
                    )
                else:
                    self.last_error_code = None
                    self.last_error = None
                return response

            except Exception as exc:
                err = classify_error(exc)
                self.last_error_code = err.code
                self.last_error = err.to_dict()
                self.circuit_breaker.record_failure(err, model=target_model)

                logger.error(
                    "[LLM_GATEWAY] role=%s code=%s type=%s status=%s attempt=%d/%d circuit_state=%s model=%s msg=%s",
                    role,
                    err.code,
                    err.error_type,
                    err.status,
                    attempt + 1,
                    attempts,
                    self.circuit_breaker.state_for_model(target_model),
                    target_model,
                    err.message,
                )

                if not err.retryable or attempt >= attempts - 1:
                    raise err from exc

                sleep_sec = resolved_backoff * (2 ** attempt)
                retry_after = (
                    parse_retry_after_seconds(exc)
                    if os.getenv("LLM_HONOR_RETRY_AFTER", "false").lower() == "true"
                    else None
                )
                if retry_after is not None:
                    # Never retry earlier than the server asked. If the wait does
                    # not fit, give up now and keep the rate_limited status.
                    max_wait = float(os.getenv("LLM_MAX_RETRY_AFTER_SEC", "60.0"))
                    if time_budget_remaining_fn is not None:
                        max_wait = min(max_wait, float(time_budget_remaining_fn()))
                    if retry_after > max_wait:
                        logger.warning(
                            "[LLM_GATEWAY] role=%s code=%s retry_after=%.2fs exceeds max_wait=%.2fs; not retrying",
                            role,
                            err.code,
                            retry_after,
                            max_wait,
                        )
                        raise err from exc
                    sleep_sec = retry_after
                if time_budget_remaining_fn is not None:
                    remaining = float(time_budget_remaining_fn())
                    if remaining <= 0.0 or sleep_sec > remaining:
                        budget_err = LLMGatewayError(
                            code=ErrorCode.TIMEOUT,
                            error_type="timeout",
                            status=408,
                            message="Global LLM time budget exceeded during retry",
                            detail=f"sleep={sleep_sec:.2f}s > remaining={remaining:.2f}s",
                            exc_class="TimeoutError",
                            retryable=False,
                            trips_circuit_breaker=False,
                        )
                        self.last_error_code = budget_err.code
                        self.last_error = budget_err.to_dict()
                        logger.error(
                            "[LLM_GATEWAY] role=%s code=%s remaining_budget=%.2fs sleep=%.2fs; aborting retry",
                            role,
                            budget_err.code,
                            remaining,
                            sleep_sec,
                        )
                        raise budget_err from exc

                time.sleep(sleep_sec)

        # Unreachable, but satisfies type checkers
        raise LLMGatewayError(
            code=ErrorCode.API_ERROR,
            error_type="api_error",
            message="LLM gateway exhausted attempts unexpectedly",
        )

    def validate_startup(
        self,
        *,
        api_key: Optional[str] = None,
        timeout: float = 10.0,
    ) -> Dict[str, Any]:
        """
        Validate the configured Anthropic API key and all configured role models
        via the Anthropic Models API (client.models.list()).

        Returns a structured health report suitable for /health["llm"] without
        exposing any secrets.
        """
        checked_at = datetime.now(timezone.utc).isoformat()
        role_cfgs = get_role_configs()

        if os.getenv("LLM_FALLBACK_ENABLED", "true").lower() != "true":
            logger.info("[STARTUP] LLM fallback disabled; skipping Anthropic startup validation.")
            return {
                "status": "disabled",
                "error_code": None,
                "key_configured": False,
                "key_fingerprint": None,
                "models_validated": False,
                "roles": {
                    name: {"model": cfg.model, "valid": None}
                    for name, cfg in role_cfgs.items()
                },
                "circuit_state": self.circuit_breaker.state,
                "last_error": None,
                "checked_at": checked_at,
            }

        key = resolve_api_key(api_key)
        if not is_valid_api_key(key):
            err = LLMGatewayError(
                code=ErrorCode.NOT_CONFIGURED,
                error_type="not_configured",
                status=None,
                message="ANTHROPIC_API_KEY is not configured or is a placeholder",
                detail="Missing or placeholder API key",
                exc_class="ConfigError",
            )
            logger.error("[STARTUP] code=%s msg=%s", err.code, err.message)
            return {
                "status": "not_configured",
                "error_code": err.code,
                "key_configured": False,
                "key_fingerprint": None,
                "models_validated": False,
                "roles": {
                    name: {"model": cfg.model, "valid": False}
                    for name, cfg in role_cfgs.items()
                },
                "circuit_state": self.circuit_breaker.state,
                "last_error": err.to_dict(),
                "checked_at": checked_at,
            }

        fp = key_fingerprint(key)
        try:
            client = self.build_client(api_key=key, timeout=timeout)
            available_ids: set[str] = set()
            page = client.models.list(limit=100)
            for _ in range(20):
                raw_models = getattr(page, "data", None) or []
                for m in raw_models:
                    mid = getattr(m, "id", "")
                    if mid:
                        available_ids.add(mid)
                if getattr(page, "has_more", False) is not True:
                    break
                last_id = getattr(page, "last_id", None) or (
                    getattr(raw_models[-1], "id", None) if raw_models else None
                )
                if not last_id:
                    break
                page = client.models.list(limit=100, after_id=last_id)

            roles_status: Dict[str, Dict[str, Any]] = {}
            missing_roles: List[str] = []
            for name, cfg in role_cfgs.items():
                is_valid = cfg.model in available_ids
                if not is_valid and hasattr(client.models, "retrieve"):
                    try:
                        retrieved = client.models.retrieve(cfg.model)
                        if getattr(retrieved, "id", None) == cfg.model:
                            available_ids.add(cfg.model)
                            is_valid = True
                    except Exception as r_exc:
                        r_err = classify_error(r_exc)
                        if r_err.code != ErrorCode.MODEL_NOT_FOUND:
                            raise r_exc
                roles_status[name] = {"model": cfg.model, "valid": is_valid}
                if not is_valid:
                    missing_roles.append(f"{name}={cfg.model}")

            if missing_roles:
                err = LLMGatewayError(
                    code=ErrorCode.MODEL_NOT_FOUND,
                    error_type="model_not_found",
                    status=404,
                    message=f"Configured Anthropic model(s) not found in Models API: {', '.join(missing_roles)}",
                    detail=f"Missing models: {', '.join(missing_roles)} (available_count={len(available_ids)})",
                    exc_class="ModelValidationError",
                    retryable=False,
                    trips_circuit_breaker=False,
                )
                logger.error(
                    "[STARTUP] code=%s key_fp=%s missing_models=%s available_count=%d",
                    err.code,
                    fp,
                    missing_roles,
                    len(available_ids),
                )
                return {
                    "status": "model_not_found",
                    "error_code": err.code,
                    "key_configured": True,
                    "key_fingerprint": fp,
                    "models_validated": False,
                    "roles": roles_status,
                    "circuit_state": self.circuit_breaker.state,
                    "last_error": err.to_dict(),
                    "checked_at": checked_at,
                }

            self.circuit_breaker.record_success()
            logger.info(
                "[STARTUP] Anthropic API key (fp=%s) and all %d role models verified via Models API.",
                fp,
                len(role_cfgs),
            )
            return {
                "status": "ok",
                "error_code": None,
                "key_configured": True,
                "key_fingerprint": fp,
                "models_validated": True,
                "roles": roles_status,
                "circuit_state": self.circuit_breaker.state,
                "last_error": None,
                "checked_at": checked_at,
            }

        except Exception as exc:
            err = classify_error(exc)
            self.circuit_breaker.record_failure(err)
            logger.error(
                "[STARTUP] Anthropic Models API validation failed: code=%s key_fp=%s status=%s type=%s msg=%s",
                err.code,
                fp,
                err.status,
                err.error_type,
                err.message,
            )
            return {
                "status": err.error_type,
                "error_code": err.code,
                "key_configured": True,
                "key_fingerprint": fp,
                "models_validated": False,
                "roles": {
                    name: {"model": cfg.model, "valid": None}
                    for name, cfg in role_cfgs.items()
                },
                "circuit_state": self.circuit_breaker.state,
                "last_error": err.to_dict(),
                "checked_at": checked_at,
            }


# Process-wide singleton gateway
_DEFAULT_GATEWAY = LLMGateway()


def get_default_gateway() -> LLMGateway:
    """Return the process-wide LLMGateway instance."""
    return _DEFAULT_GATEWAY
