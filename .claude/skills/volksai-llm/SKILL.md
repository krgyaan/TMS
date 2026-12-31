---
name: volksai-llm
description: Project rules for Claude API code in volksAi and its cost tracking in api. Use when adding or changing a Claude call, prompt, tool schema, model, token limit or price in volksAi/app or api/src/config/claude-pricing.config.ts. Use together with the claude-api skill, which covers the API itself.
---

# Claude API rules for volksAi

Edit this file to change how Claude Code works on this project. Leave `../claude-api/` alone: it is a copy of Anthropic's skill, and updating it overwrites local edits.

## Where things are

| Role | Job | Model env var | Code |
|---|---|---|---|
| 1 | Fill missing tender fields; parse resumes | `ANTHROPIC_ROLE1_MODEL` | `app/services/llm_field_resolver.py`, `app/routers/resume.py` |
| 2 | Confirm or override doubtful fields | `ANTHROPIC_ROLE2_MODEL` | `app/services/llm_field_resolver.py` |
| 3 | Bidding requirements | `ANTHROPIC_ROLE3_MODEL` | `app/services/bidding_requirements_resolver.py` |
| 4 | Annexures | `ANTHROPIC_ROLE4_MODEL` | `app/services/annexure_resolver.py` |

## Rules

- Send every Claude call through `LLMGateway.call_messages`. It owns retries, timeouts, the circuit breaker, refusals and secret redaction. The SDK client keeps `max_retries=0`.
- Model differences belong in `adapt_request_for_model` in `llm_gateway.py`, not in the callers.
- Find response blocks by `type` and `name`, never by position: a `thinking` block can come first.
- Thinking tokens count toward `max_tokens`. Leave room for them on models that think by default.
- Keep the system prompt and tool schema identical between calls, with `cache_control` on them. Tender text goes in the user message.
- Every extracted value needs a quote and a page. Return null when the document does not state it. Never guess: see `volksAi/KNOWN_ISSUES.md`.
- When adding a model, update its prices and cache minimum in `llm_efficiency.py` and its prices in `api/src/config/claude-pricing.config.ts`.
- Do not change a role's default model without comparing results on real tenders first.

## Check

From `volksAi/`: `python -m pytest app -q`. Tests mock Claude. Ask before running anything that calls the real API, because it costs money.
