import type { SandboxConfig } from "@/config/sandbox.config";
import { SandboxNotConfiguredError, SandboxValidationError } from "../../errors/sandbox.errors";
import { round2 } from "./einvoice-payload.builder";
import type { EInvoiceInput } from "./einvoice.types";

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const HSN_PATTERN = /^(?:[0-9]{4}|[0-9]{6}|[0-9]{8})$/;
const PIN_PATTERN = /^[1-9][0-9]{5}$/;
const DOC_NO_PATTERN = /^[a-zA-Z1-9][a-zA-Z0-9/-]{0,15}$/;
const PHONE_PATTERN = /^[0-9]{6,12}$/;
const EMAIL_PATTERN = /^[a-zA-Z0-9+_.-]+@[a-zA-Z0-9.-]+$/;
const MIN_INVOICE_DATE = "2025-04-01";
const TOTAL_TOLERANCE = 1;

const checkLength = (label: string, value: string, min: number, max: number, problems: string[]): void => {
    const length = value.trim().length;

    if (length < min || length > max) {
        problems.push(`${label} must be ${min} to ${max} characters`);
    }
};

export const isValidGstin = (gstin: string | null | undefined): boolean => GSTIN_PATTERN.test((gstin ?? "").trim().toUpperCase());

export const assertEInvoiceConfigured = (config: SandboxConfig): void => {
    if (!config.enabled) {
        throw new SandboxNotConfiguredError("Sandbox integration is disabled (SANDBOX_ENABLED=false)");
    }

    if (!config.einvoice.enabled || !config.einvoice.credentials || !config.einvoice.seller) {
        throw new SandboxNotConfiguredError("Sandbox e-Invoice is not configured (SANDBOX_EINVOICE_ENABLED=false or missing credentials)");
    }
};

const within = (actual: number | null, expected: number, tolerance = TOTAL_TOLERANCE): boolean => actual === null || Math.abs(round2(actual) - round2(expected)) <= tolerance;

/**
 * Pre-flight checks before any billable call. Returns nothing; throws a single
 * validation error listing every problem so the operator can fix the invoice in
 * one pass.
 */
export function assertEInvoiceReady(input: EInvoiceInput, config: SandboxConfig): void {
    assertEInvoiceConfigured(config);

    const problems: string[] = [];
    const seller = config.einvoice.seller!;

    if (!isValidGstin(input.seller.gstin) || input.seller.gstin !== seller.gstin) {
        problems.push("Seller GSTIN is missing or does not match SANDBOX_EINVOICE_GSTIN");
    }

    if (!isValidGstin(input.buyer.gstin)) {
        problems.push("Buyer GSTIN is required for a B2B e-invoice");
    }

    if (input.buyer.gstin.slice(0, 2) !== input.buyer.stateCode) {
        problems.push("Buyer state code must match the first two digits of the buyer GSTIN");
    }

    if (!PIN_PATTERN.test(input.buyer.pin)) {
        problems.push("Buyer PIN code must be six digits and cannot start with 0");
    }

    if (!input.invoiceNumber.trim()) {
        problems.push("Invoice number is required");
    } else if (!DOC_NO_PATTERN.test(input.invoiceNumber.trim())) {
        problems.push("Invoice number must be 1-16 characters and start with a letter or non-zero digit, using only letters, digits, / or -");
    }

    checkLength("Seller legal name", input.seller.legalName, 3, 100, problems);
    checkLength("Seller trade name", input.seller.tradeName, 3, 100, problems);
    checkLength("Seller address line 1", input.seller.address1, 1, 100, problems);

    if (input.seller.address2) {
        checkLength("Seller address line 2", input.seller.address2, 3, 100, problems);
    }

    checkLength("Seller location", input.seller.location, 3, 50, problems);
    checkLength("Buyer legal name", input.buyer.legalName, 3, 100, problems);
    checkLength("Buyer address", input.buyer.address, 1, 100, problems);
    checkLength("Buyer location", input.buyer.location, 3, 100, problems);

    if (input.buyer.phone !== null && !PHONE_PATTERN.test(input.buyer.phone)) {
        problems.push("Buyer phone must be 6 to 12 digits");
    }

    if (input.buyer.email !== null && !EMAIL_PATTERN.test(input.buyer.email)) {
        problems.push("Buyer email is not a valid email address");
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.invoiceDate) || Number.isNaN(new Date(`${input.invoiceDate}T00:00:00Z`).getTime())) {
        problems.push("Invoice date must be a valid YYYY-MM-DD date");
    } else if (input.invoiceDate < MIN_INVOICE_DATE) {
        problems.push("Invoice date must be on or after 01/04/2025");
    }

    if (input.items.length === 0) {
        problems.push("At least one invoice item is required");
    }

    for (const [index, item] of input.items.entries()) {
        const label = `Item ${index + 1}`;

        if (!item.description.trim()) {
            problems.push(`${label}: description is required`);
        } else {
            checkLength(`${label}: description`, item.description, 3, 300, problems);
        }

        if (!HSN_PATTERN.test(item.hsn.trim())) {
            problems.push(`${label}: HSN/SAC must be 4, 6 or 8 digits`);
        }

        if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
            problems.push(`${label}: quantity must be greater than 0`);
        }

        if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
            problems.push(`${label}: rate cannot be negative`);
        }
    }

    const assessable = round2(input.items.reduce((sum, item) => sum + item.taxableAmount, 0));
    const igst = round2(input.items.reduce((sum, item) => sum + item.igstAmount, 0));
    const cgst = round2(input.items.reduce((sum, item) => sum + item.cgstAmount, 0));
    const sgst = round2(input.items.reduce((sum, item) => sum + item.sgstAmount, 0));
    const itemTotal = round2(input.items.reduce((sum, item) => sum + item.totalAmount, 0));
    const computedTotal = round2(itemTotal + input.totals.otherCharges + input.totals.roundOff);

    if (!within(input.totals.invoiceTaxable, assessable)) {
        problems.push(`Invoice taxable amount does not match the sum of items (${assessable})`);
    }

    if (!within(input.totals.invoiceIgst, igst)) {
        problems.push(`Invoice IGST does not match the sum of items (${igst})`);
    }

    if (!within(input.totals.invoiceCgst, cgst)) {
        problems.push(`Invoice CGST does not match the sum of items (${cgst})`);
    }

    if (!within(input.totals.invoiceSgst, sgst)) {
        problems.push(`Invoice SGST does not match the sum of items (${sgst})`);
    }

    if (!within(input.totals.invoiceTotal, computedTotal, 2)) {
        problems.push(`Invoice total does not match items plus charges (${computedTotal})`);
    }

    if (problems.length > 0) {
        throw new SandboxValidationError(`e-Invoice cannot be generated: ${problems.join("; ")}`, {
            details: { problems },
        });
    }
}
