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
| `SANDBOX_ENVIRONMENT` | `test` | `test` or `production`; selects the base URL and credential pair. |
| `SANDBOX_TEST_API_KEY` | - | Required when `SANDBOX_ENVIRONMENT=test`. Must start `key_test`. Never logged. |
| `SANDBOX_TEST_API_SECRET` | - | Required when `SANDBOX_ENVIRONMENT=test`. Never logged. |
| `SANDBOX_LIVE_API_KEY` | - | Required when `SANDBOX_ENVIRONMENT=production`. Must start `key_live`. Never logged. |
| `SANDBOX_LIVE_API_SECRET` | - | Required when `SANDBOX_ENVIRONMENT=production`. Never logged. |
| `SANDBOX_API_VERSION` | `1.0.0` | Sent as `x-api-version`. |
| `SANDBOX_CONNECT_TIMEOUT_MS` | `5000` | TCP/TLS connect timeout. |
| `SANDBOX_HTTP_TIMEOUT_MS` | `30000` | Read timeout. |
| `SANDBOX_RATE_LIMIT_RPS` | `2` | Shared token-bucket rate. |
| `SANDBOX_MAX_CONCURRENCY` | `1` | Concurrent requests. |
| `SANDBOX_MAX_RETRIES` | `3` | Retries for 429/5xx/network errors. |
| `SANDBOX_RETRY_BASE_DELAY_MS` | `500` | Exponential backoff base. |
| `SANDBOX_DRY_RUN` | `false` | Build and log e-invoice payloads without calling Sandbox. |
| `SANDBOX_WEBHOOK_ENABLED` | `false` | Accept signed webhook deliveries at `/api/v1/webhook/sandbox`. |
| `SANDBOX_TEST_WEBHOOK_SECRET` | - | Required when webhooks are enabled in test. |
| `SANDBOX_LIVE_WEBHOOK_SECRET` | - | Required when webhooks are enabled in production. |

Test credentials are free and must never be used against the production host;
live credentials are billed. Prefix validation prevents swapping them.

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

### GST e-Way Bill

| Variable | Notes |
|---|---|
| `SANDBOX_EWAYBILL_ENABLED` | Enables e-Way Bill generation for sale invoices and delivery challans. |
| `SANDBOX_EWAYBILL_GSTIN` | Seller GSTIN (same taxpayer as e-Invoice). |
| `SANDBOX_EWAYBILL_USERNAME` | E-Way Bill portal API username (separate from e-Invoice credentials). |
| `SANDBOX_EWAYBILL_PASSWORD` | E-Way Bill portal API password. |
| `SANDBOX_EWAYBILL_SELLER_LEGAL_NAME` | Falls back to `SANDBOX_EINVOICE_SELLER_LEGAL_NAME`. |
| `SANDBOX_EWAYBILL_SELLER_TRADE_NAME` | Falls back to e-Invoice trade name / legal name. |
| `SANDBOX_EWAYBILL_SELLER_ADDRESS1` | Falls back to `SANDBOX_EINVOICE_SELLER_ADDRESS1`. |
| `SANDBOX_EWAYBILL_SELLER_ADDRESS2` | Optional; falls back to e-Invoice address line 2. |
| `SANDBOX_EWAYBILL_SELLER_LOCATION` | Falls back to `SANDBOX_EINVOICE_SELLER_LOCATION`. |
| `SANDBOX_EWAYBILL_SELLER_PIN` | Falls back to `SANDBOX_EINVOICE_SELLER_PIN`. |
| `SANDBOX_EWAYBILL_SELLER_STATE_CODE` | Optional; must match the GSTIN prefix. |
| `SANDBOX_EWAYBILL_THRESHOLD` | Consignment threshold in ₹ (default `50000`). Below-threshold generation requires explicit confirmation. |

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
| `GET` | `/api/v1/sale-invoices/:id/eway-bill` | `ops.sale-invoices:read` or `accounts.sale-invoices:read` |
| `POST` | `/api/v1/sale-invoices/:id/eway-bill` | same update permission |
| `POST` | `/api/v1/sale-invoices/:id/eway-bill/cancel` | same update permission |
| `GET` | `/api/v1/delivery-challans/:id/eway-bill` | `ops.delivery-challans:read` or `accounts.delivery-challans:read` |
| `POST` | `/api/v1/delivery-challans/:id/eway-bill` | same update permission |
| `POST` | `/api/v1/delivery-challans/:id/eway-bill/cancel` | same update permission |
| `GET` | `/api/v1/eway-bills?projectId=` | source read permission |
| `POST` | `/api/v1/webhook/sandbox` | public; HMAC signature verified |

Generation is allowed only after a sale invoice is finalized (`status =
invoiced`). It is idempotent: an existing generated e-invoice is returned, and a
cancelled e-invoice is never regenerated.

## Webhooks

Configure the callback in the Sandbox Console (test and live consoles are
separate):

- Test: `https://<dev-host>/api/v1/webhook/sandbox` with
  `SANDBOX_TEST_WEBHOOK_SECRET`.
- Production: `https://tmsv2.volksenergie.in/api/v1/webhook/sandbox` with
  `SANDBOX_LIVE_WEBHOOK_SECRET`.

Deliveries are authenticated with the `x-sandbox-signature` header (base64
HMAC-SHA256). Both the raw body and canonical `JSON.stringify` are accepted to
handle Sandbox's example signing method. `sandbox_webhook_events` stores only the
event, transaction id, job id, body hash, status and error. Unknown events are
recorded as `ignored`; handlers are added as async Sandbox workflows are
introduced.

## Data

- `sandbox_api_logs` records every call (operation, endpoint, status, latency,
  transaction id, error code). Payloads and credentials are never stored.
- `sandbox_e_invoices` stores one row per sale invoice: IRN, acknowledgement,
  signed invoice, signed QR, status and error details.
- `sandbox_eway_bills` stores one active row per sale invoice / delivery
  challan plus cancelled history: EWB number, validity, transport details,
  status and error details. Generation syncs `eway_bill_no` onto the source
  document and re-prints its PDF; cancellation clears it.
- `sandbox_webhook_events` stores minimal webhook metadata for idempotency and
  audit; no full payload.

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
