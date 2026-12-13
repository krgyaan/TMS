# Sandbox (sandbox.co.in) integration

Foundation for calling [Sandbox](https://sandbox.co.in/) APIs from TMS, plus GST
e-Invoicing for sale invoices.

`SANDBOX_ENABLED=false` keeps the module inert: status reports `disabled` and no
outbound request is made.

## Configuration

All values come from the environment. Required values are only validated when
the relevant feature is enabled.

| Variable | Default | Notes |
|---|---|---|
| `SANDBOX_ENABLED` | `false` | Master switch. |
| `SANDBOX_ENVIRONMENT` | `test` | `test` or `production`; selects the base URL. |
| `SANDBOX_API_KEY` | - | Required when enabled. Never logged. |
| `SANDBOX_API_SECRET` | - | Required when enabled. Never logged. |
| `SANDBOX_API_VERSION` | `1.0.0` | Sent as `x-api-version`. |
| `SANDBOX_CONNECT_TIMEOUT_MS` | `5000` | TCP/TLS connect timeout. |
| `SANDBOX_HTTP_TIMEOUT_MS` | `30000` | Read timeout. |
| `SANDBOX_RATE_LIMIT_RPS` | `2` | Shared token-bucket rate. |
| `SANDBOX_MAX_CONCURRENCY` | `1` | Concurrent requests. |
| `SANDBOX_MAX_RETRIES` | `3` | Retries for 429/5xx/network errors. |
| `SANDBOX_RETRY_BASE_DELAY_MS` | `500` | Exponential backoff base. |
| `SANDBOX_DRY_RUN` | `false` | Build and log e-invoice payloads without calling Sandbox. |

### GST e-Invoice

| Variable | Notes |
|---|---|
| `SANDBOX_EINVOICE_ENABLED` | Enables the sale-invoice e-invoice flow. |
| `SANDBOX_EINVOICE_GSTIN` | Seller GSTIN; must be enabled for e-invoicing. |
| `SANDBOX_EINVOICE_USERNAME` | e-Invoice portal API username. |
| `SANDBOX_EINVOICE_PASSWORD` | e-Invoice portal API password. |
| `SANDBOX_EINVOICE_SELLER_LEGAL_NAME` | `SellerDtls.LglNm`. |
| `SANDBOX_EINVOICE_SELLER_TRADE_NAME` | `SellerDtls.TrdNm`; defaults to the legal name. |
| `SANDBOX_EINVOICE_SELLER_ADDRESS1` | `SellerDtls.Addr1`. |
| `SANDBOX_EINVOICE_SELLER_ADDRESS2` | Optional `SellerDtls.Addr2`. |
| `SANDBOX_EINVOICE_SELLER_LOCATION` | `SellerDtls.Loc`. |
| `SANDBOX_EINVOICE_SELLER_PIN` | Six-digit `SellerDtls.Pin`. |
| `SANDBOX_EINVOICE_SELLER_STATE_CODE` | Optional; must match the GSTIN prefix. |
| `SANDBOX_EINVOICE_AUTO_GENERATE` | Reserved; generation is currently manual. |

## Authentication

Two tokens are cached independently:

1. Sandbox platform JWT from `POST /authenticate` (24 hours).
2. IRP session token from `POST /gst/compliance/e-invoice/tax-payer/authenticate`
   (per seller GSTIN).

Both use single-flight refresh. A Sandbox 401 refreshes the platform token and
retries once; an e-invoice 401 refreshes the IRP token and retries once.

## Endpoints

| Method | Route | Permission |
|---|---|---|
| `GET` | `/api/v1/sandbox/status` | `integrations:read` |
| `GET` | `/api/v1/sale-invoices/:id/einvoice` | `ops.sale-invoices:read` or `accounts.sale-invoices:read` |
| `POST` | `/api/v1/sale-invoices/:id/einvoice` | `ops.sale-invoices:update` or `accounts.sale-invoices:update` |
| `POST` | `/api/v1/sale-invoices/:id/einvoice/cancel` | same as generate |
| `GET` | `/api/v1/sale-invoices/:id/einvoice/pdf` | read permission |

Generation is allowed only after a sale invoice is finalized (`status =
invoiced`). It is idempotent: an existing generated e-invoice is returned, and a
cancelled e-invoice is never regenerated.

## Data

- `sandbox_api_logs` records every call (operation, endpoint, status, latency,
  transaction id, error code). Payloads and credentials are never stored.
- `sandbox_e_invoices` stores one row per sale invoice: IRN, acknowledgement,
  signed invoice, signed QR, status and error details.

## Safety

- HTTPS only, redirects rejected, connect/read timeouts, and an 8 MiB response
  cap.
- Logs never include tokens, passwords or full provider payloads.
- The `SANDBOX_*` prefix refers to sandbox.co.in, not the `MAIL_MODE=sandbox`
  mail behaviour.
- Rate limiting and concurrency are shared per process.

## Tests

```bash
cd api
pnpm exec jest --runInBand sandbox einvoice
```

No test calls the real Sandbox API.
