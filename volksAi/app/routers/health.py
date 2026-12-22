import logging
from typing import Dict, Any, Optional
from fastapi import APIRouter

router = APIRouter(tags=["Health"])
logger = logging.getLogger(__name__)

_health_state: Dict[str, Any] = {
    "status": "ok",
    "llm": {
        "status": "ok",
        "error_code": None,
        "key_configured": None,
        "key_fingerprint": None,
        "models_validated": False,
        "roles": {},
        "circuit_state": "closed",
        "last_error": None,
        "checked_at": None,
    },
}


def set_health_status(
    overall_status: str,
    llm_status: str = "ok",
    last_error: Optional[Dict[str, Any]] = None,
    llm_details: Optional[Dict[str, Any]] = None,
):
    global _health_state
    _health_state["status"] = overall_status
    llm_block: Dict[str, Any] = {
        "status": llm_status,
        "error_code": (last_error or {}).get("code") if isinstance(last_error, dict) else None,
        "key_configured": _health_state["llm"].get("key_configured"),
        "key_fingerprint": _health_state["llm"].get("key_fingerprint"),
        "models_validated": _health_state["llm"].get("models_validated", False),
        "roles": _health_state["llm"].get("roles", {}),
        "circuit_state": _health_state["llm"].get("circuit_state", "closed"),
        "last_error": last_error,
        "checked_at": _health_state["llm"].get("checked_at"),
    }
    if llm_details:
        llm_block.update(llm_details)
        llm_block["status"] = llm_details.get("status", llm_status)
        if "last_error" not in llm_details:
            llm_block["last_error"] = last_error
    _health_state["llm"] = llm_block


def get_health_state() -> Dict[str, Any]:
    from app.services.llm_gateway import get_default_gateway

    cb = get_default_gateway().circuit_breaker
    state = dict(_health_state)
    llm_copy = dict(_health_state.get("llm") or {})
    llm_copy["circuit_state"] = cb.state
    model_circuits = cb.model_states()
    if model_circuits:
        llm_copy["model_circuits"] = model_circuits
    state["llm"] = llm_copy
    return state


@router.get("/health")
async def health_check():
    """Liveness & readiness probe polled by TMS NestJS API."""
    return get_health_state()
