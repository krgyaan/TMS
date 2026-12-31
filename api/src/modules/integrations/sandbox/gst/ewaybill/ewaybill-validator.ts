import type { SandboxConfig } from "@/config/sandbox.config";
import { SandboxNotConfiguredError, SandboxValidationError } from "../../errors/sandbox.errors";
import { round2 } from "../einvoice/einvoice-payload.builder";
import { getGstStateCode, isValidGstin } from "@/utils/gst.util";
import type { EwayBillInput } from "./ewaybill.types";

export { isValidGstin };

const HSN_PATTERN = /^(?:[0-9]{4}|[0-9]{6}|[0-9]{8})$/;
const PIN_PATTERN = /^[1-9][0-9]{5}$/;
const INVOICE_NUMBER_PATTERN = /^VE\/T\/\d{2}-\d{2}\/\d{4,}$/;
const CHALLAN_NUMBER_PATTERN = /^VE\/DC\/\d{2}-\d{2}\/\d{4,}$/;
const PHONE_PATTERN = /^[0-9]{6,12}$/;
const EMAIL_PATTERN = /^[a-zA-Z0-9+_.-]+@[a-zA-Z0-9.-]+$/;
const MIN_DOCUMENT_DATE = "2025-04-01";

const checkLength = (label: string, value: string, min: number, max: number, problems: string[]): void => {
    const length = value.trim().length;

    if (length < min || length > max) {
        problems.push(`${label} must be ${min} to ${max} characters`);
    }
};

export const assertEwayBillConfigured = (config: SandboxConfig): void => {
    if (!config.enabled) {
        throw new SandboxNotConfiguredError("Sandbox integration is disabled (SANDBOX_ENABLED=false)");
    }

    if (!config.ewaybill.enabled || !config.ewaybill.credentials || !config.ewaybill.seller) {
        throw new SandboxNotConfiguredError("Sandbox e-Way Bill is not configured (SANDBOX_EWAYBILL_ENABLED=false or missing credentials)");
    }
};

/**
 * Returns threshold guidance for a consignment. Interstate movements require an
 * E-Way Bill above ₹50,000; intra-state thresholds vary by state, so we surface
 * a warning rather than hard-blocking below the configured threshold.
 */
export const ewayBillThresholdInfo = (taxableValue: number, isInterstate: boolean, threshold: number) => {
    const effectiveThreshold = threshold;
    const required = taxableValue > effectiveThreshold;

    return {
        consignmentValue: round2(taxableValue),
        threshold: effectiveThreshold,
        interstate: isInterstate,
        required,
    };
};

/**
 * Pre-flight checks before the billable generate call. Collects every problem
 * into one validation error so the operator can fix the document in one pass.
 */
export function assertEwayBillReady(input: EwayBillInput, config: SandboxConfig): void {
    assertEwayBillConfigured(config);

    const problems: string[] = [];
    const seller = config.ewaybill.seller!;

    if (!isValidGstin(input.seller.gstin) || input.seller.gstin !== seller.gstin) {
        problems.push("Seller GSTIN is missing or does not match SANDBOX_EWAYBILL_GSTIN");
    }

    if (input.docType !== "INV" && input.docType !== "CHL") {
        problems.push("Document type must be INV (tax invoice) or CHL (delivery challan)");
    }

    if (!input.docNumber.trim()) {
        problems.push("Document number is required");
    } else if (input.docType === "INV" && !INVOICE_NUMBER_PATTERN.test(input.docNumber.trim())) {
        problems.push("Invoice number must match VE/T/YY-YY/xxxx (e.g. VE/T/26-27/0001)");
    } else if (input.docType === "CHL" && !CHALLAN_NUMBER_PATTERN.test(input.docNumber.trim())) {
        problems.push("Delivery challan number must match VE/DC/YY-YY/xxxx");
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.docDate) || Number.isNaN(new Date(`${input.docDate}T00:00:00Z`).getTime())) {
        problems.push("Document date must be a valid YYYY-MM-DD date");
    } else if (input.docDate < MIN_DOCUMENT_DATE) {
        problems.push("Document date must be on or after 01/04/2025");
    }

    if (!isValidGstin(input.buyer.gstin)) {
        problems.push("A valid recipient GSTIN is required for a B2B e-Way Bill");
    }

    const buyerStateCode = getGstStateCode(input.buyer.gstin);

    if (!buyerStateCode) {
        problems.push("Recipient state code must match the first two digits of the recipient GSTIN");
    } else if (input.buyer.stateCode && input.buyer.stateCode !== buyerStateCode) {
        problems.push("Recipient state code must match the first two digits of the recipient GSTIN");
    }

    if (!PIN_PATTERN.test(input.seller.pin)) {
        problems.push("Seller PIN code must be six digits and cannot start with 0");
    }

    if (!PIN_PATTERN.test(input.buyer.pin)) {
        problems.push("Recipient PIN code must be six digits and cannot start with 0");
    }

    checkLength("Seller name", input.seller.name, 3, 100, problems);
    checkLength("Seller address", input.seller.address, 1, 100, problems);
    checkLength("Seller location", input.seller.location, 3, 50, problems);
    checkLength("Recipient name", input.buyer.name, 3, 100, problems);
    checkLength("Recipient address", input.buyer.address, 1, 100, problems);
    checkLength("Recipient location", input.buyer.location, 3, 50, problems);

    if (input.buyer.phone !== null && !PHONE_PATTERN.test(input.buyer.phone)) {
        problems.push("Recipient phone must be 6 to 12 digits");
    }

    if (input.buyer.email !== null && !EMAIL_PATTERN.test(input.buyer.email)) {
        problems.push("Recipient email is not a valid email address");
    }

    if (input.items.length === 0) {
        problems.push("At least one document item is required");
    }

    for (const [index, item] of input.items.entries()) {
        const label = `Item ${index + 1}`;

        if (!item.description.trim()) {
            problems.push(`${label}: description is required`);
        } else {
            checkLength(`${label}: description`, item.description, 3, 100, problems);
        }

        if (!HSN_PATTERN.test(item.hsn.trim())) {
            problems.push(`${label}: HSN/SAC must be 4, 6 or 8 digits`);
        }

        if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
            problems.push(`${label}: quantity must be greater than 0`);
        }

        if (!Number.isFinite(item.taxableAmount) || item.taxableAmount < 0) {
            problems.push(`${label}: taxable value cannot be negative`);
        }
    }

    const transport = input.transport;

    if (!["1", "2", "3", "4"].includes(transport.mode)) {
        problems.push("Transport mode must be 1 (Road), 2 (Rail), 3 (Air) or 4 (Ship)");
    }

    if (transport.mode === "1") {
        if (!transport.vehicleNumber || !normalizeVehicleNumber(transport.vehicleNumber)) {
            problems.push("Vehicle number is required for road transport");
        }

        if (!transport.distanceKm || !Number.isFinite(transport.distanceKm) || transport.distanceKm <= 0) {
            problems.push("Transport distance (km) must be greater than 0 for road transport");
        }
    }

    if (transport.transporterGstin && !isValidGstin(transport.transporterGstin)) {
        problems.push("Transporter GSTIN is not a valid 15-character GSTIN");
    }

    if (transport.lrDate && !/^\d{4}-\d{2}-\d{2}$/.test(transport.lrDate)) {
        problems.push("LR date must be a valid YYYY-MM-DD date");
    }

    const computedTaxable = round2(input.items.reduce((sum, item) => sum + item.taxableAmount, 0));
    const taxTotal = round2(input.items.reduce((sum, item) => sum + item.igstAmount + item.cgstAmount + item.sgstAmount, 0)) + round2(input.totals.cessAmount);
    const expectedTotal = round2(computedTaxable + taxTotal + input.totals.otherCharges + input.totals.roundOff);

    if (Math.abs(round2(input.totals.invoiceTotal) - expectedTotal) > 2) {
        problems.push(`Document total does not match items plus charges (${expectedTotal})`);
    }

    const threshold = config.ewaybill.threshold;
    const consignmentValue = round2(input.totals.invoiceTotal);
    const required = consignmentValue > threshold;

    if (!required && !input.overrideThreshold) {
        problems.push(`Consignment value ₹${consignmentValue.toFixed(2)} is below the configured E-Way Bill threshold ₹${threshold.toFixed(2)}. Confirm to generate anyway.`);
    }

    if (problems.length > 0) {
        throw new SandboxValidationError(`e-Way Bill cannot be generated: ${problems.join("; ")}`, {
            details: { problems },
        });
    }
}

function normalizeVehicleNumber(value: string): string {
    return value.replace(/\s+/g, "").toUpperCase();
}
