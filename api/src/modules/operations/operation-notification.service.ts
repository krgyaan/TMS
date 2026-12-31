import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';
import { DRIZZLE } from '../../db/database.module';
import type { DbInstance } from '../../db';
import { users } from '../../db/schemas/';
import { projects } from '../../db/schemas/master/projects.schema';
import { teams } from '../../db/schemas/master/teams.schema';
import { instrumentBgDetails, instrumentChequeDetails, instrumentDdDetails, instrumentFdrDetails, paymentInstruments, paymentRequests } from '../../db/schemas/tendering/payment-requests.schema';
import { instrumentSuretyBondDetails } from '../../db/schemas/tendering/instrument-surety-bond-details.schema';
import { purchaseOrders } from '../../db/schemas/operations/purchase-orders.schema';
import { vendorWorkOrders } from '../../db/schemas/operations/vendor-work-orders.schema';
import { tenderInfos } from '../../db/schemas/tendering/tenders.schema';
import { OpenwaService } from '../../openwa/openwa.service';
import { GROUPS, resolveTeamPoGroup } from '../../config/groups';
import { WhatsappJidResolver } from '../notifications/helpers/whatsapp-jid.resolver';
import { PublicLinkService } from '../public-notifications/public-link.service';
import type { VendorSendInput } from './vendor-dispatch/vendor-dispatch.types';

// Accounts approver (Sunil) tagged when a TL approves a PO / WO
const ACCOUNTS_APPROVER_USER_ID = 42;
const ACCOUNTS_APPROVER_FALLBACK_JID = '917042977096@c.us';

const BG_PURPOSE_LABELS: Record<string, string> = {
  ADVANCE_PAYMENT: 'Advance Payment',
  SECURITY_DEPOSIT: 'Security Deposit',
  SECURITY: 'Security Deposit',
  SECURITY_BOND_DEPOSIT: 'Security Bond/Deposit',
  COUNTER_GUARANTEE: 'Counter Guarantee',
  FINANCIAL: 'Financial',
  PERFORMANCE: 'Performance BG',
  PERFORMANCE_BG: 'Performance BG',
};

const formatBgPurposeLabel = (value?: string | null): string => {
  const raw = value?.trim();
  if (!raw) return 'N/A';
  return BG_PURPOSE_LABELS[raw.toUpperCase()] ?? raw;
};

const FDR_PURPOSE_LABELS: Record<string, string> = {
  EMD: 'EMD',
  SECURITY_DEPOSIT: 'Security Deposit',
  BANK_GUARANTEE: 'Bank Guarantee',
  OTHER_SECURITY: 'Other Security',
  PAYABLE: 'Other Payment',
  OTHER_PAYMENT: 'Other Payment',
  FINANCIAL: 'Financial',
  COUNTER_GUARANTEE: 'Counter Guarantee',
  PERFORMANCE: 'Performance BG',
  PERFORMANCE_BG: 'Performance BG',
};

const formatFdrPurposeLabel = (value?: string | null, fallback = 'Other Payment'): string => {
  const raw = value?.trim();
  if (!raw) return fallback;
  const mapped = FDR_PURPOSE_LABELS[raw.toUpperCase()];
  if (mapped) return mapped;
  return raw
    .toLowerCase()
    .split(/[_\s]+/)
    .filter((word) => word.length > 0)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
};

// DD purposes share most labels with FDR, so reuse the same formatter.
const formatDdPurposeLabel = (value?: string | null, fallback = 'Other Payment'): string =>
  formatFdrPurposeLabel(value, fallback);


export interface PaymentRequestNotificationData {
  requestNo: string;
  amount: string | number;
  partyName: string | null;
  portalLink: string | null;
  requestedBy: number;
  category: string;
}

export interface PaymentDoneNotificationData {
  requestNo?: string;
  amount: string | number;
  partyName: string | null;
  portalLink: string | null;
  utrNumber: string | null;
  requestedBy: number;
  category: string;
}

export interface RejectionNotificationData {
  requestNo?: string;
  amount: string | number;
  partyName: string | null;
  portalLink: string | null;
  rejectionReason: string | null;
  requestedBy: number;
  category: string;
}

export interface MakerDoneNotificationData {
  requestNo?: string;
  amount: string | number;
  partyName: string | null;
  portalLink: string | null;
  requestedBy: number;
  category: string;
}

export interface TlRejectFieldFeedback {
  field: string;
  label?: string;
  remark: string;
}

export interface TlEditFieldFeedback {
  field: string;
  label?: string;
  oldValue: string;
  newValue: string;
  remark?: string;
}

export interface TlFeedbackPayload {
  action: 'approve' | 'reject' | 'edit';
  generalRemark?: string | null;
  rejectionFields?: TlRejectFieldFeedback[];
  editFields?: TlEditFieldFeedback[];
  actedBy?: number;
  actedAt?: string;
}

export interface SubmitTlApprovalDto {
  tlStatus: number; // 1 = Approve, 2 = Reject, 3 = Edit Requested
  tlComment?: string;
  rejectionFields?: TlRejectFieldFeedback[];
  editFields?: TlEditFieldFeedback[];
  /** Only used with tlStatus 1: whether to send the PO/VWO copy to the vendor after Accounts approves. */
  vendorSend?: VendorSendInput;
}

export interface PoCreatedNotificationData {
  purchaseOrderId?: number;
  poNumber: string;
  sellerName: string | null;
  grandTotal: string | number;
  projectName: string | null;
  tenderNo?: string | null;
  tenderName?: string | null;
  teamId?: number | null;
  createdBy: number;
}

export interface HoWarehouseInItemData {
  itemCodeLabel: string;
  itemDescription: string;
  warehouse: 'HO' | 'Project';
  qty: number;
  amount: number;
  updatedBalance?: number | null;
  make?: string | null;
  model?: string | null;
  remark?: string | null;
}

export interface HoWarehouseInNotificationData {
  plNumber?: string | null;
  partyLabel?: string | null;
  items: HoWarehouseInItemData[];
  createdBy?: number | null;
  createdByName?: string | null;
  recordedAt?: string | Date;
}

export interface PoTlDecisionNotificationData {
  purchaseOrderId: number;
  poNumber: string;
  sellerName: string | null;
  grandTotal: string | number;
  projectName: string | null;
  tdsPercentage?: string | null;
  amountAfterTds?: string | null;
  tlStatus: 1 | 2 | 3;
  tlComment: string | null;
  rejectionFields?: TlRejectFieldFeedback[];
  editFields?: TlEditFieldFeedback[];
  actedBy: number;
  createdBy: number | null;
  teamId: number | null;
}

export interface PoApprovalNotificationData {
  purchaseOrderId?: number;
  poNumber: string;
  sellerName: string | null;
  grandTotal: string | number;
  tdsPercentage: string | null;
  amountAfterTds: string | null;
  approvedBy: number;
}

export interface PoRejectedNotificationData {
  purchaseOrderId?: number;
  poNumber: string;
  sellerName: string | null;
  grandTotal: string | number;
  remark: string | null;
  rejectedBy: number;
}

export interface PoUpdatedNotificationData {
  purchaseOrderId?: number;
  poNumber: string;
  sellerName: string | null;
  projectName?: string | null;
  grandTotal?: string | number;
  teamId?: number | null;
  updatedBy: number;
}

export interface VwoCreatedNotificationData {
  vendorWorkOrderId?: number;
  woNumber: string;
  sellerName: string | null;
  grandTotal: string | number;
  projectName: string | null;
  tenderNo?: string | null;
  tenderName?: string | null;
  teamId?: number | null;
  createdBy: number;
}

export interface VwoTlDecisionNotificationData {
  vendorWorkOrderId: number;
  woNumber: string;
  sellerName: string | null;
  grandTotal: string | number;
  projectName: string | null;
  tdsPercentage?: string | null;
  amountAfterTds?: string | null;
  tlStatus: 1 | 2 | 3;
  tlComment: string | null;
  rejectionFields?: TlRejectFieldFeedback[];
  editFields?: TlEditFieldFeedback[];
  actedBy: number;
  createdBy: number | null;
  teamId: number | null;
}

export interface VwoApprovalNotificationData {
  vendorWorkOrderId?: number;
  woNumber: string;
  sellerName: string | null;
  grandTotal: string | number;
  tdsPercentage: string | null;
  amountAfterTds: string | null;
  approvedBy: number;
}

export interface VwoRejectedNotificationData {
  vendorWorkOrderId?: number;
  woNumber: string;
  sellerName: string | null;
  grandTotal: string | number;
  remark: string | null;
  rejectedBy: number;
}

export interface VwoUpdatedNotificationData {
  vendorWorkOrderId?: number;
  woNumber: string;
  sellerName: string | null;
  projectName?: string | null;
  grandTotal?: string | number | null;
  teamId?: number | null;
  updatedBy: number;
}

export interface SiCreatedNotificationData {
  saleInvoiceId?: number;
  invoiceNumber: string;
  buyerName: string | null;
  grandTotal: string | number;
  projectName: string | null;
  tenderNo?: string | null;
  tenderName?: string | null;
  teamId?: number | null;
  createdBy: number;
}

export interface SiTlDecisionNotificationData {
  saleInvoiceId: number;
  invoiceNumber: string;
  buyerName: string | null;
  grandTotal: string | number;
  projectName: string | null;
  tlStatus: 1 | 2 | 3;
  tlComment: string | null;
  rejectionFields?: TlRejectFieldFeedback[];
  editFields?: TlEditFieldFeedback[];
  actedBy: number;
  createdBy: number | null;
  teamId: number | null;
}

export interface SiApprovalNotificationData {
  saleInvoiceId?: number;
  invoiceNumber: string;
  buyerName: string | null;
  grandTotal: string | number;
  approvedBy: number;
}

export interface SiRejectedNotificationData {
  saleInvoiceId?: number;
  invoiceNumber: string;
  buyerName: string | null;
  grandTotal: string | number;
  remark: string | null;
  rejectedBy: number;
}

export interface SiUpdatedNotificationData {
  saleInvoiceId?: number;
  invoiceNumber: string;
  buyerName: string | null;
  projectName?: string | null;
  grandTotal?: string | number | null;
  teamId?: number | null;
  updatedBy: number;
}

export interface DcCreatedNotificationData {
  deliveryChallanId?: number;
  challanNumber: string;
  buyerName: string | null;
  grandTotal: string | number;
  projectName: string | null;
  teamId?: number | null;
  createdBy: number;
}

export interface DcTlDecisionNotificationData {
  deliveryChallanId: number;
  challanNumber: string;
  buyerName: string | null;
  grandTotal: string | number;
  projectName: string | null;
  tlStatus: 1 | 2 | 3;
  tlComment: string | null;
  rejectionFields?: TlRejectFieldFeedback[];
  editFields?: TlEditFieldFeedback[];
  actedBy: number;
  createdBy: number | null;
  teamId: number | null;
}

export interface DcApprovalNotificationData {
  deliveryChallanId?: number;
  challanNumber: string;
  buyerName: string | null;
  grandTotal: string | number;
  approvedBy: number;
}

export interface DcRejectedNotificationData {
  deliveryChallanId?: number;
  challanNumber: string;
  buyerName: string | null;
  grandTotal: string | number;
  remark: string | null;
  rejectedBy: number;
}

export interface DcUpdatedNotificationData {
  deliveryChallanId?: number;
  challanNumber: string;
  buyerName: string | null;
  projectName?: string | null;
  grandTotal?: string | number | null;
  teamId?: number | null;
  updatedBy: number;
}

export interface WoBasicDetailsCreatedData {
  woBasicDetailId: number;
  organizationName: string | null;
  projectName: string | null;
  projectCode: string | null;
  woValuePreGst: string | null;
  actorName?: string | null;
  teamMemberName?: string | null;
}

export interface WoBasicDetailsUpdatedData extends WoBasicDetailsCreatedData {}

export interface WoBasicDetailsRevisedData extends WoBasicDetailsCreatedData {
  revisionNumber: number;
  revisionNotes?: string | null;
}

export interface ChequeWhatsAppRow {
  amount: string | number | null;
  requestId: number | null;
  projectId: number | null;
  projectName: string | null;
  requestProjectName: string | null;
  requestedByName: string | null;
  chequeNeededIn: string | null;
  chequeNo?: string | null;
  paymentAgainst: string | null;
  poNumber: string | null;
  woNumber: string | null;
}

function getChequeAppBaseUrl(): string {
  return (
    process.env.PUBLIC_APP_URL ||
    process.env.FRONTEND_URL ||
    'http://localhost:5173'
  ).replace(/\/+$/, '');
}

export function buildChequeActionAppUrl(instrumentId?: number | null): string | null {
  if (!instrumentId) return null;
  return `${getChequeAppBaseUrl()}/bi-dashboard/cheque/action/${instrumentId}`;
}

export function buildChequeDetailsAppUrl(requestId?: number | null): string | null {
  if (!requestId) return null;
  return `${getChequeAppBaseUrl()}/bi-dashboard/cheque/details/${requestId}`;
}

export function formatChequeRequiredTime(value?: string | null): string {
  const raw = value?.trim();
  if (!raw) return 'N/A';
  return /^\d+$/.test(raw) ? `${raw} Hours` : raw;
}

export function buildChequeRequestLines(row: ChequeWhatsAppRow): string[] {
  const amount = row.amount ? Number(row.amount).toLocaleString('en-IN') : 'N/A';
  const lines: string[] = [
    `Project: ${row.projectName || row.requestProjectName || 'N/A'}`,
  ];

  if (row.paymentAgainst === 'vwo' || (!row.poNumber && row.woNumber)) {
    lines.push(`VWO No.: ${row.woNumber || 'N/A'}`);
  } else {
    lines.push(`PO No.: ${row.poNumber || row.woNumber || 'N/A'}`);
  }

  lines.push(`Amount: ₹${amount}`);
  lines.push(`Required Time: ${formatChequeRequiredTime(row.chequeNeededIn)}`);
  return lines;
}

export type ChequeActionKind = 'accepted' | 'rejected';

export function buildChequeActionLines(
  kind: ChequeActionKind,
  row: ChequeWhatsAppRow,
  actorName?: string | null,
  reason?: string | null,
): string[] {
  const actor = actorName?.trim();
  const heading = kind === 'accepted' ? '*Cheque Created*' : '*Cheque Rejected*';
  const lines: string[] = [
    actor ? `${heading} @${actor}` : heading,
    ...buildChequeRequestLines(row).filter((line) => !line.startsWith('Required Time:')),
  ];

  if (kind === 'rejected' && row.chequeNo?.trim()) {
    lines.push(`Cheque No.: ${row.chequeNo.trim()}`);
  }
  if (kind === 'rejected') {
    lines.push(`Reason: ${reason?.trim() || 'N/A'}`);
  }
  if (actor) {
    lines.push(`Action By: ${actor}`);
  }

  return lines;
}

export function buildChequeRequestMessage(row: ChequeWhatsAppRow, reviewUrl?: string | null): string {
  const lines = [
    `*New Cheque Requested*`,
    ...buildChequeRequestLines(row),
    `Created By: ${row.requestedByName || 'Unknown'}`,
  ];
  if (reviewUrl) {
    lines.push(`Review: ${reviewUrl}`);
  }
  return lines.join('\n');
}

export function buildChequeActionMessage(
  kind: ChequeActionKind,
  row: ChequeWhatsAppRow,
  actorName: string | null | undefined,
  detailsUrl?: string | null,
  reason?: string | null,
): string {
  const lines = buildChequeActionLines(kind, row, actorName, reason);
  if (detailsUrl) {
    lines.push(`Review: ${detailsUrl}`);
  }
  return lines.join('\n');
}

/**
 * Sending half of operation notifications.
 *
 * This is the code that actually builds and delivers the WhatsApp messages. It
 * runs in the `tms-worker` process (see `operation-notification.worker.ts`), never
 * on the HTTP request path: the request only enqueues a job through
 * `OperationNotificationService`, the facade re-exported at the bottom of this file.
 */
@Injectable()
export class OperationNotificationSender {
  private readonly logger = new Logger(OperationNotificationSender.name);

  private readonly OPEN_CATEGORIES = new Set([
    'imprest', 'communication', 'courier', 'insurance', 'software',
    'office_expenses', 'printing_stationary', 'office_maintenance',
    'portal_renewal_charges', 'professional_charges', 'od_ac_interest',
    'asset_purchase', 'po', 'vwo', 'others', 'gem_charges',
    'registration_charges', 'pop_charges', 'bank_charges', 'diwali_gift_expenses',
    'inventory_purchase', 'dd', 'bt', 'pop', 'bg', 'sb', 'fdr',
    'sd_vendor', 'sd_landlord', 'emd', 'EMD', 'Tender Fee', 'Processing Fee',
  ]);

  private readonly CATEGORY_LABELS: Record<string, string> = {
    upload_invoice: 'Upload Invoice',
    new_pi: 'New PI',
    po: 'PO',
    vwo: 'Work Order (V)',
    others: 'Imprest',
    imprest: 'Imprest',
    fixed: 'Fixed',
    loan_return: 'Loan Repayment/Return',
    own_bank: 'Own Bank',
    capital_asset_purchase: 'Capital/Asset Purchase',
    communication: 'Communication',
    courier: 'Courier',
    electricity: 'Electricity',
    rent: 'Rent',
    emi: 'EMI',
    salary: 'Salary',
    software: 'Software',
    office_expenses: 'Office Expenses',
    od_ac_interest: 'OD A/C Interest',
    printing_stationary: 'Printing & Stationary',
    office_maintenance: 'Office Maintenance',
    related_party: 'Related Party',
    nbfc_oc_acc: 'NBFC OC Account',
    nbfc_od_acc: 'NBFC OD Account',
    loan_principal_return: 'Loan Principal Return',
    AU_5242: 'AU Current Account (AU_5242)',
    AU_5180: 'AU Inflow Account (AU_5180)',
    AU_5190: 'AU Expenses Account (AU_5190)',
    AU_8316: 'AU Outflow Account (AU_8316)',
    AU_9589: 'AU EMD Account (AU_9589)',
    AU_9284: 'AU Cash Reserve Account (AU_9284)',
    amex_cc: 'Amex Company Credit Card',
    investment: 'Investment',
    asset_purchase: 'Asset Purchase',
    portal_renewal_charges: 'Portal Renewal Charges',
    professional_charges: 'Professional Charges',
    insurance: 'Insurance',
    YES_BANK_2011: 'Yes Bank Inflow Account (2011)',
    YES_BANK_0771: 'Yes Bank (0771)',
    inventory_purchase: 'Inventory Purchase',
    gem_charges: 'GeM Charges',
    registration_charges: 'Registration Charges',
    pop_charges: 'POP Charges',
    bank_charges: 'Bank Charges',
    cc_ac_interest: 'CC A/C Interest',
    esi: 'ESI',
    pf: 'PF',
    gst: 'GST',
    tds: 'TDS',
    income_tax: 'Income Tax',
    diwali_gift_expenses: 'Diwali/Gift Expenses',
    dd: 'Demand Draft',
    bt: 'Bank Transfer',
    pop: 'Pay On Portal',
    bg: 'Bank Guarantee',
    sb: 'Surity Bond',
    fdr: 'Fixed Deposit Receipt',
    sd_vendor: 'Security Deposit - Vendor',
    sd_landlord: 'Security Deposit - Landlord',
    emd: 'EMD',
    EMD: 'EMD',
    'Tender Fee': 'Tender Fee',
    'Processing Fee': 'Processing Fee',
  };

  private readonly USER_RESTRICTED_CATEGORIES: Record<string, number[]> = {
    salary: [7, 21, 26],
    related_party: [7, 21, 26],
    investment: [7, 21, 26],
  };

  private readonly TEAM5_CATEGORIES = new Set([
    'electricity', 'rent', 'emi', 'nbfc_oc_acc', 'loan_principal_return',
    'AU_5242', 'AU_5180', 'AU_5190', 'AU_8316', 'AU_9589', 'AU_9284',
    'amex_cc', 'YES_BANK_2011', 'YES_BANK_0771',
  ]);

  constructor(
    private readonly openwa: OpenwaService,
    @Inject(DRIZZLE) private readonly db: DbInstance,
    private readonly jidResolver: WhatsappJidResolver,
    private readonly publicLink: PublicLinkService,
  ) {}

  private resolveTargets(category: string): { type: 'group'; group: string } | { type: 'users'; userIds: number[] } | { type: 'accounts_group' } | null {
    if (this.OPEN_CATEGORIES.has(category)) {
      return { type: 'group', group: GROUPS.PAYMENTS };
    }
    const userIds = this.USER_RESTRICTED_CATEGORIES[category];
    if (userIds) {
      return { type: 'users', userIds };
    }
    if (this.TEAM5_CATEGORIES.has(category)) {
      return { type: 'accounts_group' };
    }
    return null;
  }

  private async sendToTargets(
    text: string,
    target: { type: 'group'; group: string } | { type: 'users'; userIds: number[] } | { type: 'accounts_group' },
    mentions?: string[],
  ): Promise<void> {
    switch (target.type) {
      case 'group': {
        if (mentions && mentions.length > 0) {
          await this.openwa.sendText(target.group, text, mentions);
        } else {
          await this.openwa.sendText(target.group, text);
        }
        break;
      }
      case 'users': {
        const jidPromises = target.userIds.map(id => this.jidResolver.toJid(id));
        const jids = (await Promise.all(jidPromises)).filter((jid): jid is string => jid !== null);
        await Promise.all(jids.map(jid => this.openwa.sendText(jid, text)));
        break;
      }
      case 'accounts_group': {
        this.logger.log(`[ACCOUNTS_GROUP] Notification (not sent - no JID configured):\n${text}`);
        break;
      }
    }
  }

  private labelForCategory(category: string): string {
    const label = this.CATEGORY_LABELS[category];
    if (label) {
      return label;
    }
    if (!category) {
      return 'N/A';
    }
    return category
      .split('_')
      .map(word => (word === word.toUpperCase() && word.length > 1 ? word : word.charAt(0).toUpperCase() + word.slice(1)))
      .join(' ');
  }

  private async buildText(
    header: string,
    data: { amount: string | number; partyName: string | null; portalLink: string | null; category: string; requestNo?: string; utrNumber?: string | null; rejectionReason?: string | null },
    userName: string,
    isPaymentDone: boolean = false,
    isRejection: boolean = false,
  ): Promise<string> {
    const lines: string[] = [];

    if (isPaymentDone) {
      lines.push(`*Payment Done* @${userName}`);
    } else if (isRejection) {
      lines.push(`*Maker Rejected* @${userName}`);
    } else if (header === 'Maker Done') {
      lines.push(`*Maker Done* @${userName}`);
    } else {
      lines.push(header);
    }

    lines.push(`Request: ${data.requestNo || 'N/A'}`);
    lines.push(`Amount: ₹${data.amount}`);
    lines.push(`Party: ${data.partyName || data.portalLink || 'N/A'}`);
    lines.push(`Category: ${this.labelForCategory(data.category)}`);

    if (isPaymentDone && data.utrNumber) {
      lines.push(`UTR: ${data.utrNumber}`);
    }

    if (isRejection && data.rejectionReason) {
      lines.push(`Reason: ${data.rejectionReason}`);
    }

    if (header === '*New Payment Request*') {
      lines.push(`Requested by: ${userName}`);
    }

    return lines.join('\n');
  }

  async notifyNewPaymentRequest(data: PaymentRequestNotificationData): Promise<void> {
    try {
      const target = this.resolveTargets(data.category);
      if (!target) {
        this.logger.warn(`No notification target for category: ${data.category}`);
        return;
      }

      if (target.type === 'accounts_group') {
        this.logger.log(`[SKIP] Accounts group notification not sent (no JID configured): category=${data.category}`);
        return;
      }

      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.requestedBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const text = await this.buildText('*New Payment Request*', {
        amount: data.amount,
        partyName: data.partyName,
        portalLink: data.portalLink,
        category: data.category,
        requestNo: data.requestNo,
      }, userName);

      await this.sendToTargets(text, target);
    } catch (err) {
      this.logger.warn(`Failed to send payment request notification: ${err}`);
    }
  }

  async notifyPaymentDone(data: PaymentDoneNotificationData): Promise<void> {
    try {
      const target = this.resolveTargets(data.category);
      if (!target) {
        this.logger.warn(`No notification target for category: ${data.category}`);
        return;
      }

      if (target.type === 'accounts_group') {
        this.logger.log(`[SKIP] Accounts group notification not sent (no JID configured): category=${data.category}`);
        return;
      }

      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.requestedBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const text = await this.buildText('Payment Done', {
        requestNo: data.requestNo,
        amount: data.amount,
        partyName: data.partyName,
        portalLink: data.portalLink,
        category: data.category,
        utrNumber: data.utrNumber,
      }, userName, true);

      await this.sendToTargets(text, target);
    } catch (err) {
      this.logger.warn(`Failed to send payment done notification: ${err}`);
    }
  }

  async notifyRejection(data: RejectionNotificationData): Promise<void> {
    try {
      const target = this.resolveTargets(data.category);
      if (!target) {
        this.logger.warn(`No notification target for category: ${data.category}`);
        return;
      }

      if (target.type === 'accounts_group') {
        this.logger.log(`[SKIP] Accounts group notification not sent (no JID configured): category=${data.category}`);
        return;
      }

      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.requestedBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const text = await this.buildText('Rejection', {
        requestNo: data.requestNo,
        amount: data.amount,
        partyName: data.partyName,
        portalLink: data.portalLink,
        category: data.category,
        rejectionReason: data.rejectionReason,
      }, userName, false, true);

      await this.sendToTargets(text, target);
    } catch (err) {
      this.logger.warn(`Failed to send rejection notification: ${err}`);
    }
  }

  async notifyMakerDone(data: MakerDoneNotificationData): Promise<void> {
    try {
      const target = this.resolveTargets(data.category);
      if (!target) {
        this.logger.warn(`No notification target for category: ${data.category}`);
        return;
      }

      if (target.type === 'accounts_group') {
        this.logger.log(`[SKIP] Accounts group notification not sent (no JID configured): category=${data.category}`);
        return;
      }

      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.requestedBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const text = await this.buildText('Maker Done', {
        requestNo: data.requestNo,
        amount: data.amount,
        partyName: data.partyName,
        portalLink: data.portalLink,
        category: data.category,
      }, userName);

      await this.sendToTargets(text, target);
    } catch (err) {
      this.logger.warn(`Failed to send maker done notification: ${err}`);
    }
  }

  private resolveBgGroup(teamId?: number | null): string | null {
    if (teamId === 1) return GROUPS.ACBG;
    if (teamId === 2) return GROUPS.DCBG;
    return null;
  }

  private async resolveBgTeamId(request: {
    projectId?: number | null;
    tenderId?: number | null;
    requestedBy?: number | null;
  }): Promise<number | null> {
    if (request.projectId) {
      const [project] = await this.db
        .select({ teamName: projects.teamName })
        .from(projects)
        .where(eq(projects.id, Number(request.projectId)))
        .limit(1);
      if (project?.teamName) {
        const [team] = await this.db
          .select({ id: teams.id })
          .from(teams)
          .where(eq(teams.name, project.teamName))
          .limit(1);
        if (team) return team.id;
      }
    }

    if (request.tenderId) {
      const [tender] = await this.db
        .select({ team: tenderInfos.team })
        .from(tenderInfos)
        .where(eq(tenderInfos.id, Number(request.tenderId)))
        .limit(1);
      if (tender?.team) return tender.team;
    }

    if (request.requestedBy) {
      const [requester] = await this.db
        .select({ team: users.team })
        .from(users)
        .where(eq(users.id, Number(request.requestedBy)))
        .limit(1);
      if (requester?.team) return requester.team;
    }

    return null;
  }

  private async buildDirectBgApprovalAppUrl(instrumentId?: number | null): Promise<string | null> {
    if (!instrumentId) return null;
    const relativePath = `/bi-dashboard/bank-guarantee/approval/${instrumentId}`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    try {
      const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'bg-tl-approval');
      if (shortUrl) return shortUrl;
    } catch (err) {
      this.logger.warn(`Failed to build short BG approval URL: ${err}`);
    }
    return fallbackUrl;
  }

  private async loadBgWhatsAppContext(instrumentId: number) {
    const [row] = await this.db
      .select({
        amount: paymentInstruments.amount,
        requestId: paymentRequests.id,
        projectId: paymentRequests.projectId,
        tenderId: paymentRequests.tenderId,
        projectName: paymentRequests.projectName,
        tenderNo: paymentRequests.tenderNo,
        requestedBy: paymentRequests.requestedBy,
        requestedByName: users.name,
        bgPurpose: instrumentBgDetails.bgPurpose,
        beneficiaryName: instrumentBgDetails.beneficiaryName,
        tenderName: tenderInfos.tenderName,
      })
      .from(paymentInstruments)
      .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
      .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
      .leftJoin(tenderInfos, and(
        eq(tenderInfos.id, paymentRequests.tenderId),
        ne(paymentRequests.tenderId, 0),
      ))
      .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
      .where(and(
        eq(paymentInstruments.id, instrumentId),
        eq(paymentInstruments.instrumentType, 'BG'),
      ))
      .limit(1);

    if (!row) {
      this.logger.warn(`BG instrument ${instrumentId} not found for WhatsApp notification`);
      return null;
    }

    const teamId = await this.resolveBgTeamId(row);
    const group = this.resolveBgGroup(teamId);
    if (!group) {
      this.logger.warn(`No BG WhatsApp group mapped for team ${teamId ?? 'unknown'} — skipping instrument ${instrumentId}`);
      return null;
    }

    const url = await this.buildDirectBgApprovalAppUrl(instrumentId);
    return { row, group, url };
  }

  private buildBgWhatsAppLines(row: any): string[] {
    const isProject = Number(row.projectId) > 0;
    const projectOrTender = isProject
      ? `Project: ${row.projectName || row.tenderNo || 'N/A'}`
      : `Tender: ${[row.tenderNo, row.tenderName].filter(Boolean).join(' - ') || 'N/A'}`;

    return [
      `Purpose: ${formatBgPurposeLabel(row.bgPurpose)}`,
      projectOrTender,
      `Beneficiary: ${row.beneficiaryName || 'N/A'}`,
      `Amount: ₹${row.amount ? Number(row.amount).toLocaleString('en-IN') : 'N/A'}`,
    ];
  }

  private async sendGroupWhatsApp(label: string, group: string, lines: string[]): Promise<void> {
    const text = lines.join('\n');
    if (process.env.OPENWA_DRY_RUN === 'true') {
      this.logger.log(`[DRY_RUN] ${label}:\n${text}`);
      return;
    }
    await this.sendToTargets(text, { type: 'group', group });
  }

  private async sendBgWhatsAppMessage(instrumentId: number, group: string, lines: string[]): Promise<void> {
    await this.sendGroupWhatsApp(`BG WhatsApp for instrument ${instrumentId}`, group, lines);
  }

  private async buildDirectSuretyBondActionAppUrl(instrumentId?: number | null): Promise<string | null> {
    if (!instrumentId) return null;
    const relativePath = `/bi-dashboard/surety-bond/action/${instrumentId}`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    try {
      const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'sb-action');
      if (shortUrl) return shortUrl;
    } catch (err) {
      this.logger.warn(`Failed to build short Surety Bond action URL: ${err}`);
    }
    return fallbackUrl;
  }

  private async buildDirectSuretyBondDetailsAppUrl(requestId?: number | null): Promise<string | null> {
    if (!requestId) return null;
    const relativePath = `/bi-dashboard/surety-bond/details/${requestId}`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    try {
      const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'sb-details');
      if (shortUrl) return shortUrl;
    } catch (err) {
      this.logger.warn(`Failed to build short Surety Bond details URL: ${err}`);
    }
    return fallbackUrl;
  }

  private async loadSuretyBondWhatsAppContext(instrumentId: number) {
    const [row] = await this.db
      .select({
        amount: paymentInstruments.amount,
        purpose: paymentInstruments.purpose,
        requestId: paymentRequests.id,
        requestType: paymentRequests.type,
        requestPurpose: paymentRequests.purpose,
        projectId: paymentRequests.projectId,
        tenderId: paymentRequests.tenderId,
        projectName: paymentRequests.projectName,
        tenderNo: paymentRequests.tenderNo,
        requestedByName: users.name,
        tenderName: tenderInfos.tenderName,
        totalCharges: instrumentSuretyBondDetails.totalCharges,
      })
      .from(paymentInstruments)
      .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
      .leftJoin(instrumentSuretyBondDetails, eq(instrumentSuretyBondDetails.instrumentId, paymentInstruments.id))
      .leftJoin(tenderInfos, and(
        eq(tenderInfos.id, paymentRequests.tenderId),
        ne(paymentRequests.tenderId, 0),
      ))
      .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
      .where(and(
        eq(paymentInstruments.id, instrumentId),
        eq(paymentInstruments.instrumentType, 'Surety Bond'),
      ))
      .limit(1);

    if (!row) {
      this.logger.warn(`Surety Bond instrument ${instrumentId} not found for WhatsApp notification`);
      return null;
    }

    // Old entries are not notified, mirroring the Surety Bond request email.
    if (row.requestType === 'Old Entries') {
      return null;
    }

    const url = await this.buildDirectSuretyBondActionAppUrl(instrumentId);
    return { row, url };
  }

  private buildSuretyBondWhatsAppLines(row: any): string[] {
    const isProject = Number(row.projectId) > 0;
    const projectOrTender = isProject
      ? `Project: ${row.projectName || row.tenderNo || 'N/A'}`
      : `Tender: ${[row.tenderNo, row.tenderName].filter(Boolean).join(' - ') || 'N/A'}`;

    const rawPurpose = row.requestPurpose || row.purpose || 'EMD';
    const purposeText = /pbg|performance/i.test(String(rawPurpose)) ? 'PBG' : 'EMD';

    const amount = row.amount ? Number(row.amount).toLocaleString('en-IN') : 'N/A';
    const netPremium = row.totalCharges != null
      ? Number(row.totalCharges).toLocaleString('en-IN')
      : 'N/A';

    return [
      `Purpose: ${purposeText}`,
      projectOrTender,
      `Amount: ₹${amount}`,
      `Net Premium: ₹${netPremium}`,
    ];
  }

  async notifySuretyBondCreated(instrumentId: number): Promise<void> {
    try {
      const ctx = await this.loadSuretyBondWhatsAppContext(instrumentId);
      if (!ctx) return;

      const lines: string[] = [
        `*New Surety Bond Requested*`,
        ...this.buildSuretyBondWhatsAppLines(ctx.row),
        `Created By: ${ctx.row.requestedByName || 'Unknown'}`,
      ];

      if (ctx.url) {
        lines.push(`Review: ${ctx.url}`);
      }

      await this.sendGroupWhatsApp(`Surety Bond WhatsApp for instrument ${instrumentId}`, GROUPS.VESB, lines);
    } catch (err) {
      this.logger.warn(`Failed to send Surety Bond WhatsApp notification: ${err}`);
    }
  }

  async notifySuretyBondUpdated(
    instrumentId: number,
    data: { updatedByName?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadSuretyBondWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.updatedByName
        ? `*Surety Bond Updated* @${data.updatedByName}`
        : `*Surety Bond Updated*`;

      const lines: string[] = [
        heading,
        ...this.buildSuretyBondWhatsAppLines(ctx.row),
      ];

      if (ctx.url) {
        lines.push(`Review & Approve: ${ctx.url}`);
      }

      await this.sendGroupWhatsApp(`Surety Bond updated WhatsApp for instrument ${instrumentId}`, GROUPS.VESB, lines);
    } catch (err) {
      this.logger.warn(`Failed to send Surety Bond updated notification: ${err}`);
    }
  }

  private buildSuretyBondDecisionLines(row: any): string[] {
    const isProject = Number(row.projectId) > 0;
    const projectOrTender = isProject
      ? `Project: ${row.projectName || row.tenderNo || 'N/A'}`
      : `Tender: ${[row.tenderNo, row.tenderName].filter(Boolean).join(' - ') || 'N/A'}`;

    const rawPurpose = row.requestPurpose || row.purpose || 'EMD';
    const purposeText = /pbg|performance/i.test(String(rawPurpose)) ? 'PBG' : 'EMD';

    const amount = row.amount ? Number(row.amount).toLocaleString('en-IN') : 'N/A';

    return [
      `Purpose: ${purposeText}`,
      projectOrTender,
      `Amount: ₹${amount}`,
    ];
  }

  async notifySuretyBondAccountsApproved(
    instrumentId: number,
    data: { actorName?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadSuretyBondWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.actorName
        ? `*Surety Bond Accepted* @${data.actorName}`
        : `*Surety Bond Accepted*`;

      const lines: string[] = [
        heading,
        ...this.buildSuretyBondDecisionLines(ctx.row),
      ];

      const url = await this.buildDirectSuretyBondDetailsAppUrl(ctx.row.requestId);
      if (url) {
        lines.push(`View in TMS: ${url}`);
      }

      await this.sendGroupWhatsApp(`Surety Bond accepted WhatsApp for instrument ${instrumentId}`, GROUPS.VESB, lines);
    } catch (err) {
      this.logger.warn(`Failed to send Surety Bond accepted notification: ${err}`);
    }
  }

  async notifySuretyBondAccountsRejected(
    instrumentId: number,
    data: { actorName?: string | null; remarks?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadSuretyBondWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.actorName
        ? `*Surety Bond Rejected* @${data.actorName}`
        : `*Surety Bond Rejected*`;

      const lines: string[] = [
        heading,
        ...this.buildSuretyBondDecisionLines(ctx.row),
      ];

      if (data.remarks?.trim()) {
        lines.push(`Remarks: ${data.remarks.trim()}`);
      }

      const url = await this.buildDirectSuretyBondDetailsAppUrl(ctx.row.requestId);
      if (url) {
        lines.push(`View in TMS: ${url}`);
      }

      await this.sendGroupWhatsApp(`Surety Bond rejected WhatsApp for instrument ${instrumentId}`, GROUPS.VESB, lines);
    } catch (err) {
      this.logger.warn(`Failed to send Surety Bond rejected notification: ${err}`);
    }
  }

  private async resolveRequestTeamIdFromTenderOrProject(row: { tenderId?: number | null; projectId?: number | null }): Promise<number | null> {
    // Team is derived from the tender, then the project. Never from the requester.
    if (row.tenderId && Number(row.tenderId) > 0) {
      const [tender] = await this.db
        .select({ team: tenderInfos.team })
        .from(tenderInfos)
        .where(eq(tenderInfos.id, Number(row.tenderId)))
        .limit(1);
      if (tender?.team) return tender.team;
    }

    if (row.projectId) {
      const [project] = await this.db
        .select({ teamName: projects.teamName })
        .from(projects)
        .where(eq(projects.id, Number(row.projectId)))
        .limit(1);
      if (project?.teamName) {
        const [team] = await this.db
          .select({ id: teams.id })
          .from(teams)
          .where(eq(teams.name, project.teamName))
          .limit(1);
        if (team) return team.id;
      }
    }

    return null;
  }

  private resolveFdrGroup(teamId: number | null): string | null {
    if (teamId === 1) return GROUPS.ACFDR;
    if (teamId === 2) return GROUPS.DCFDR;
    return null;
  }

  private async buildDirectFdrActionAppUrl(instrumentId?: number | null): Promise<string | null> {
    if (!instrumentId) return null;
    const relativePath = `/bi-dashboard/fdr/action/${instrumentId}?section=accounts-form`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    try {
      const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'fdr-action');
      if (shortUrl) return shortUrl;
    } catch (err) {
      this.logger.warn(`Failed to build short FDR action URL: ${err}`);
    }
    return fallbackUrl;
  }

  private async buildDirectFdrDetailsAppUrl(requestId?: number | null): Promise<string | null> {
    if (!requestId) return null;
    const relativePath = `/bi-dashboard/fdr/details/${requestId}`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    try {
      const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'fdr-details');
      if (shortUrl) return shortUrl;
    } catch (err) {
      this.logger.warn(`Failed to build short FDR details URL: ${err}`);
    }
    return fallbackUrl;
  }

  private async loadFdrWhatsAppContext(instrumentId: number) {
    const [row] = await this.db
      .select({
        amount: paymentInstruments.amount,
        favouring: paymentInstruments.favouring,
        requestId: paymentRequests.id,
        tenderId: paymentRequests.tenderId,
        projectId: paymentRequests.projectId,
        projectName: paymentRequests.projectName,
        tenderNo: paymentRequests.tenderNo,
        requestedByName: users.name,
        tenderName: tenderInfos.tenderName,
        fdrPurpose: instrumentFdrDetails.fdrPurpose,
      })
      .from(paymentInstruments)
      .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
      .leftJoin(instrumentFdrDetails, eq(instrumentFdrDetails.instrumentId, paymentInstruments.id))
      .leftJoin(tenderInfos, and(
        eq(tenderInfos.id, paymentRequests.tenderId),
        ne(paymentRequests.tenderId, 0),
      ))
      .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
      .where(and(
        eq(paymentInstruments.id, instrumentId),
        eq(paymentInstruments.instrumentType, 'FDR'),
      ))
      .limit(1);

    if (!row) {
      this.logger.warn(`FDR instrument ${instrumentId} not found for WhatsApp notification`);
      return null;
    }

    const teamId = await this.resolveRequestTeamIdFromTenderOrProject(row);
    const group = this.resolveFdrGroup(teamId);
    if (!group) {
      this.logger.warn(`No FDR WhatsApp group mapped for team ${teamId ?? 'unknown'} — skipping instrument ${instrumentId}`);
      return null;
    }

    const url = await this.buildDirectFdrActionAppUrl(instrumentId);
    return { row, group, url };
  }

  private buildFdrWhatsAppLines(row: any): string[] {
    const isProject = Number(row.projectId) > 0;
    const projectOrTender = isProject
      ? `Project: ${row.projectName || row.tenderNo || 'N/A'}`
      : `Tender: ${[row.tenderNo, row.tenderName].filter(Boolean).join(' - ') || 'N/A'}`;

    const amount = row.amount ? Number(row.amount).toLocaleString('en-IN') : 'N/A';

    return [
      `Purpose: ${formatFdrPurposeLabel(row.fdrPurpose)}`,
      projectOrTender,
      `Beneficiary: ${row.favouring || 'N/A'}`,
      `Amount: ₹${amount}`,
    ];
  }

  async notifyFdrCreated(instrumentId: number): Promise<void> {
    try {
      const ctx = await this.loadFdrWhatsAppContext(instrumentId);
      if (!ctx) return;

      const lines: string[] = [
        `*New FDR Requested*`,
        ...this.buildFdrWhatsAppLines(ctx.row),
        `Created By: ${ctx.row.requestedByName || 'Unknown'}`,
      ];

      if (ctx.url) {
        lines.push(`Review: ${ctx.url}`);
      }

      await this.sendGroupWhatsApp(`FDR WhatsApp for instrument ${instrumentId}`, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send FDR WhatsApp notification: ${err}`);
    }
  }

  async notifyFdrUpdated(
    instrumentId: number,
    data: { updatedByName?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadFdrWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.updatedByName
        ? `*FDR Updated* @${data.updatedByName}`
        : `*FDR Updated*`;

      const lines: string[] = [
        heading,
        ...this.buildFdrWhatsAppLines(ctx.row),
      ];

      if (ctx.url) {
        lines.push(`Review & Approve: ${ctx.url}`);
      }

      await this.sendGroupWhatsApp(`FDR updated WhatsApp for instrument ${instrumentId}`, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send FDR updated notification: ${err}`);
    }
  }

  async notifyFdrAccountsApproved(
    instrumentId: number,
    data: { actorName?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadFdrWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.actorName
        ? `*FDR Accepted* @${data.actorName}`
        : `*FDR Accepted*`;

      const lines: string[] = [
        heading,
        ...this.buildFdrWhatsAppLines(ctx.row),
      ];

      const url = await this.buildDirectFdrDetailsAppUrl(ctx.row.requestId);
      if (url) {
        lines.push(`View in TMS: ${url}`);
      }

      await this.sendGroupWhatsApp(`FDR accepted WhatsApp for instrument ${instrumentId}`, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send FDR accepted notification: ${err}`);
    }
  }

  async notifyFdrAccountsRejected(
    instrumentId: number,
    data: { actorName?: string | null; remarks?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadFdrWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.actorName
        ? `*FDR Rejected* @${data.actorName}`
        : `*FDR Rejected*`;

      const lines: string[] = [
        heading,
        ...this.buildFdrWhatsAppLines(ctx.row),
      ];

      if (data.remarks?.trim()) {
        lines.push(`Remarks: ${data.remarks.trim()}`);
      }

      const url = await this.buildDirectFdrDetailsAppUrl(ctx.row.requestId);
      if (url) {
        lines.push(`View in TMS: ${url}`);
      }

      await this.sendGroupWhatsApp(`FDR rejected WhatsApp for instrument ${instrumentId}`, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send FDR rejected notification: ${err}`);
    }
  }

  private resolveDdGroup(teamId: number | null): string | null {
    if (teamId === 1) return GROUPS.ACDD;
    if (teamId === 2) return GROUPS.DCDD;
    return null;
  }

  private async buildDirectChequeActionAppUrl(instrumentId?: number | null): Promise<string | null> {
    if (!instrumentId) return null;
    const relativePath = `/bi-dashboard/cheque/action/${instrumentId}`;
    const fallbackUrl = buildChequeActionAppUrl(instrumentId);

    try {
      const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'chq-action');
      if (shortUrl) return shortUrl;
    } catch (err) {
      this.logger.warn(`Failed to build short Cheque action URL: ${err}`);
    }
    return fallbackUrl;
  }

  private async buildDirectChequeDetailsAppUrl(requestId?: number | null): Promise<string | null> {
    if (!requestId) return null;
    const relativePath = `/bi-dashboard/cheque/details/${requestId}`;
    const fallbackUrl = buildChequeDetailsAppUrl(requestId);

    try {
      const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'chq-details');
      if (shortUrl) return shortUrl;
    } catch (err) {
      this.logger.warn(`Failed to build short Cheque details URL: ${err}`);
    }
    return fallbackUrl;
  }

  private async loadChequeWhatsAppContext(instrumentId: number) {
    const [row] = await this.db
      .select({
        amount: paymentInstruments.amount,
        requestId: paymentRequests.id,
        projectId: paymentRequests.projectId,
        projectName: projects.projectName,
        requestProjectName: paymentRequests.projectName,
        requestedByName: users.name,
        chequeNeededIn: instrumentChequeDetails.chequeNeeds,
        chequeNo: instrumentChequeDetails.chequeNo,
        paymentAgainst: instrumentChequeDetails.paymentAgainst,
        poNumber: purchaseOrders.poNumber,
        woNumber: vendorWorkOrders.woNumber,
      })
      .from(paymentInstruments)
      .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
      .leftJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
      .leftJoin(projects, eq(projects.id, paymentRequests.projectId))
      .leftJoin(purchaseOrders, eq(purchaseOrders.id, instrumentChequeDetails.purchaseOrderId))
      .leftJoin(vendorWorkOrders, eq(vendorWorkOrders.id, instrumentChequeDetails.vendorWorkOrderId))
      .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
      .where(and(
        eq(paymentInstruments.id, instrumentId),
        eq(paymentInstruments.instrumentType, 'Cheque'),
      ))
      .limit(1);

    if (!row) {
      this.logger.warn(`Cheque instrument ${instrumentId} not found for WhatsApp notification`);
      return null;
    }

    // Only payment cheques raised from Operations > Raise Payment (BI project cheques).
    if (!row.projectId) {
      return null;
    }

    const url = await this.buildDirectChequeActionAppUrl(instrumentId);
    return { row, url };
  }

  async notifyChequeCreated(instrumentId: number): Promise<void> {
    try {
      const ctx = await this.loadChequeWhatsAppContext(instrumentId);
      if (!ctx) return;

      const text = buildChequeRequestMessage(ctx.row, ctx.url);
      await this.sendGroupWhatsApp(
        `Cheque request WhatsApp for instrument ${instrumentId}`,
        GROUPS.PAYMENTS,
        text.split('\n'),
      );
    } catch (err) {
      this.logger.warn(`Failed to send Cheque WhatsApp notification: ${err}`);
    }
  }

  private async loadChequeActionWhatsAppContext(instrumentId: number) {
    const [row] = await this.db
      .select({
        amount: paymentInstruments.amount,
        requestId: paymentRequests.id,
        projectId: paymentRequests.projectId,
        projectName: projects.projectName,
        requestProjectName: paymentRequests.projectName,
        requestedByName: users.name,
        chequeNeededIn: instrumentChequeDetails.chequeNeeds,
        chequeNo: instrumentChequeDetails.chequeNo,
        paymentAgainst: instrumentChequeDetails.paymentAgainst,
        poNumber: purchaseOrders.poNumber,
        woNumber: vendorWorkOrders.woNumber,
      })
      .from(paymentInstruments)
      .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
      .leftJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
      .leftJoin(projects, eq(projects.id, paymentRequests.projectId))
      .leftJoin(purchaseOrders, eq(purchaseOrders.id, instrumentChequeDetails.purchaseOrderId))
      .leftJoin(vendorWorkOrders, eq(vendorWorkOrders.id, instrumentChequeDetails.vendorWorkOrderId))
      .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
      .where(and(
        eq(paymentInstruments.id, instrumentId),
        eq(paymentInstruments.instrumentType, 'Cheque'),
      ))
      .limit(1);

    if (!row) {
      this.logger.warn(`Cheque instrument ${instrumentId} not found for WhatsApp notification`);
      return null;
    }

    // Only payment cheques raised from Operations > Raise Payment (BI project cheques).
    if (!row.projectId) {
      return null;
    }

    const url = await this.buildDirectChequeDetailsAppUrl(row.requestId);
    return { row, url };
  }

  async notifyChequeAccepted(
    instrumentId: number,
    data?: { actorName?: string | null },
  ): Promise<void> {
    try {
      const ctx = await this.loadChequeActionWhatsAppContext(instrumentId);
      if (!ctx) return;

      const text = buildChequeActionMessage('accepted', ctx.row, data?.actorName, ctx.url);
      await this.sendGroupWhatsApp(
        `Cheque created WhatsApp for instrument ${instrumentId}`,
        GROUPS.PAYMENTS,
        text.split('\n'),
      );
    } catch (err) {
      this.logger.warn(`Failed to send Cheque Created WhatsApp notification: ${err}`);
    }
  }

  async notifyChequeRejected(
    instrumentId: number,
    data?: { actorName?: string | null; reason?: string | null },
  ): Promise<void> {
    try {
      const ctx = await this.loadChequeActionWhatsAppContext(instrumentId);
      if (!ctx) return;

      const text = buildChequeActionMessage(
        'rejected',
        ctx.row,
        data?.actorName,
        ctx.url,
        data?.reason,
      );
      await this.sendGroupWhatsApp(
        `Cheque rejected WhatsApp for instrument ${instrumentId}`,
        GROUPS.PAYMENTS,
        text.split('\n'),
      );
    } catch (err) {
      this.logger.warn(`Failed to send Cheque Rejected WhatsApp notification: ${err}`);
    }
  }

  private async buildDirectDdActionAppUrl(instrumentId?: number | null): Promise<string | null> {
    if (!instrumentId) return null;
    const relativePath = `/bi-dashboard/demand-draft/action/${instrumentId}`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    try {
      const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'dd-action');
      if (shortUrl) return shortUrl;
    } catch (err) {
      this.logger.warn(`Failed to build short DD action URL: ${err}`);
    }
    return fallbackUrl;
  }

  private async buildDirectDdDetailsAppUrl(requestId?: number | null): Promise<string | null> {
    if (!requestId) return null;
    const relativePath = `/bi-dashboard/demand-draft/details/${requestId}`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    try {
      const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'dd-details');
      if (shortUrl) return shortUrl;
    } catch (err) {
      this.logger.warn(`Failed to build short DD details URL: ${err}`);
    }
    return fallbackUrl;
  }

  private async loadDdWhatsAppContext(instrumentId: number) {
    const [row] = await this.db
      .select({
        amount: paymentInstruments.amount,
        favouring: paymentInstruments.favouring,
        instrumentPurpose: paymentInstruments.purpose,
        requestId: paymentRequests.id,
        tenderId: paymentRequests.tenderId,
        projectId: paymentRequests.projectId,
        projectName: paymentRequests.projectName,
        tenderNo: paymentRequests.tenderNo,
        requestedByName: users.name,
        tenderName: tenderInfos.tenderName,
        ddPurpose: instrumentDdDetails.ddPurpose,
      })
      .from(paymentInstruments)
      .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
      .leftJoin(instrumentDdDetails, eq(instrumentDdDetails.instrumentId, paymentInstruments.id))
      .leftJoin(tenderInfos, and(
        eq(tenderInfos.id, paymentRequests.tenderId),
        ne(paymentRequests.tenderId, 0),
      ))
      .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
      .where(and(
        eq(paymentInstruments.id, instrumentId),
        eq(paymentInstruments.instrumentType, 'DD'),
      ))
      .limit(1);

    if (!row) {
      this.logger.warn(`DD instrument ${instrumentId} not found for WhatsApp notification`);
      return null;
    }

    const teamId = await this.resolveRequestTeamIdFromTenderOrProject(row);
    const group = this.resolveDdGroup(teamId);
    if (!group) {
      this.logger.warn(`No DD WhatsApp group mapped for team ${teamId ?? 'unknown'} — skipping instrument ${instrumentId}`);
      return null;
    }

    const url = await this.buildDirectDdActionAppUrl(instrumentId);
    return { row, group, url };
  }

  private buildDdWhatsAppLines(row: any): string[] {
    const isProject = Number(row.projectId) > 0;
    const projectOrTender = isProject
      ? `Project: ${row.projectName || row.tenderNo || 'N/A'}`
      : `Tender: ${[row.tenderNo, row.tenderName].filter(Boolean).join(' - ') || 'N/A'}`;

    const amount = row.amount ? Number(row.amount).toLocaleString('en-IN') : 'N/A';

    return [
      `Purpose: ${formatDdPurposeLabel(row.instrumentPurpose || row.ddPurpose)}`,
      projectOrTender,
      `Beneficiary: ${row.favouring || 'N/A'}`,
      `Amount: ₹${amount}`,
    ];
  }

  async notifyDdCreated(instrumentId: number): Promise<void> {
    try {
      const ctx = await this.loadDdWhatsAppContext(instrumentId);
      if (!ctx) return;

      const lines: string[] = [
        `*New DD Requested*`,
        ...this.buildDdWhatsAppLines(ctx.row),
        `Created By: ${ctx.row.requestedByName || 'Unknown'}`,
      ];

      if (ctx.url) {
        lines.push(`Review: ${ctx.url}`);
      }

      await this.sendGroupWhatsApp(`DD WhatsApp for instrument ${instrumentId}`, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send DD WhatsApp notification: ${err}`);
    }
  }

  async notifyDdUpdated(
    instrumentId: number,
    data: { updatedByName?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadDdWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.updatedByName
        ? `*DD Updated* @${data.updatedByName}`
        : `*DD Updated*`;

      const lines: string[] = [
        heading,
        ...this.buildDdWhatsAppLines(ctx.row),
      ];

      if (ctx.url) {
        lines.push(`Review & Approve: ${ctx.url}`);
      }

      await this.sendGroupWhatsApp(`DD updated WhatsApp for instrument ${instrumentId}`, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send DD updated notification: ${err}`);
    }
  }

  async notifyDdAccountsApproved(
    instrumentId: number,
    data: { actorName?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadDdWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.actorName
        ? `*DD Accepted* @${data.actorName}`
        : `*DD Accepted*`;

      const lines: string[] = [
        heading,
        ...this.buildDdWhatsAppLines(ctx.row),
      ];

      const url = await this.buildDirectDdDetailsAppUrl(ctx.row.requestId);
      if (url) {
        lines.push(`View in TMS: ${url}`);
      }

      await this.sendGroupWhatsApp(`DD accepted WhatsApp for instrument ${instrumentId}`, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send DD accepted notification: ${err}`);
    }
  }

  async notifyDdAccountsRejected(
    instrumentId: number,
    data: { actorName?: string | null; remarks?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadDdWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.actorName
        ? `*DD Rejected* @${data.actorName}`
        : `*DD Rejected*`;

      const lines: string[] = [
        heading,
        ...this.buildDdWhatsAppLines(ctx.row),
      ];

      if (data.remarks?.trim()) {
        lines.push(`Remarks: ${data.remarks.trim()}`);
      }

      const url = await this.buildDirectDdDetailsAppUrl(ctx.row.requestId);
      if (url) {
        lines.push(`View in TMS: ${url}`);
      }

      await this.sendGroupWhatsApp(`DD rejected WhatsApp for instrument ${instrumentId}`, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send DD rejected notification: ${err}`);
    }
  }

  async notifyBgCreated(instrumentId: number): Promise<void> {
    try {
      const ctx = await this.loadBgWhatsAppContext(instrumentId);
      if (!ctx) return;

      const lines: string[] = [
        `*New BG Requested - TL Approval Required*`,
        ...this.buildBgWhatsAppLines(ctx.row),
        `Created By: ${ctx.row.requestedByName || 'Unknown'}`,
      ];

      if (ctx.url) {
        lines.push(`Review and Approve: ${ctx.url}`);
      }

      await this.sendBgWhatsAppMessage(instrumentId, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send BG TL approval notification: ${err}`);
    }
  }

  async notifyBgApproved(
    instrumentId: number,
    data: { actorName?: string | null; remarks?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadBgWhatsAppContext(instrumentId);
      if (!ctx) return;

      const lines: string[] = [
        `*BG Approved by TL — Pending Accounts Approval*`,
        ...this.buildBgWhatsAppLines(ctx.row),
      ];

      if (data.actorName) {
        lines.push(`Approved By: ${data.actorName}`);
      }
      if (data.remarks?.trim()) {
        lines.push(`Remarks: ${data.remarks.trim()}`);
      }
      if (ctx.url) {
        lines.push(`View in TMS: ${ctx.url}`);
      }

      await this.sendBgWhatsAppMessage(instrumentId, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send BG approved notification: ${err}`);
    }
  }

  async notifyBgRejected(
    instrumentId: number,
    data: { actorName?: string | null; remarks?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadBgWhatsAppContext(instrumentId);
      if (!ctx) return;

      const lines: string[] = [
        `*BG Rejected by TL*`,
        ...this.buildBgWhatsAppLines(ctx.row),
      ];

      if (data.actorName) {
        lines.push(`Rejected By: ${data.actorName}`);
      }
      if (data.remarks?.trim()) {
        lines.push(`Remarks: ${data.remarks.trim()}`);
      }
      if (ctx.url) {
        lines.push(`View in TMS: ${ctx.url}`);
      }

      await this.sendBgWhatsAppMessage(instrumentId, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send BG rejected notification: ${err}`);
    }
  }

  async notifyBgAccountsApproved(
    instrumentId: number,
    data: { actorName?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadBgWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.actorName
        ? `*BG Approved* @${data.actorName}`
        : `*BG Approved*`;

      const lines: string[] = [
        heading,
        ...this.buildBgWhatsAppLines(ctx.row),
      ];

      if (ctx.url) {
        lines.push(`View in TMS: ${ctx.url}`);
      }

      await this.sendBgWhatsAppMessage(instrumentId, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send BG accounts-approved notification: ${err}`);
    }
  }

  async notifyBgAccountsRejected(
    instrumentId: number,
    data: { actorName?: string | null; remarks?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadBgWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.actorName
        ? `*BG Rejected* @${data.actorName}`
        : `*BG Rejected*`;

      const lines: string[] = [
        heading,
        ...this.buildBgWhatsAppLines(ctx.row),
      ];

      if (data.remarks?.trim()) {
        lines.push(`Remarks: ${data.remarks.trim()}`);
      }
      if (ctx.url) {
        lines.push(`View in TMS: ${ctx.url}`);
      }

      await this.sendBgWhatsAppMessage(instrumentId, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send BG accounts-rejected notification: ${err}`);
    }
  }

  async notifyBgUpdated(
    instrumentId: number,
    data: { updatedByName?: string | null } = {},
  ): Promise<void> {
    try {
      const ctx = await this.loadBgWhatsAppContext(instrumentId);
      if (!ctx) return;

      const heading = data.updatedByName
        ? `*BG Updated — TL Approval Required* @${data.updatedByName}`
        : `*BG Updated — TL Approval Required*`;

      const lines: string[] = [
        heading,
        ...this.buildBgWhatsAppLines(ctx.row),
      ];

      if (ctx.url) {
        lines.push(`Review & Approve: ${ctx.url}`);
      }

      await this.sendBgWhatsAppMessage(instrumentId, ctx.group, lines);
    } catch (err) {
      this.logger.warn(`Failed to send BG updated notification: ${err}`);
    }
  }

  async notifyPoApproved(data: PoApprovalNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.approvedBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const poUrl = await this.buildDirectPoAppUrl(data.purchaseOrderId);
      const lines: string[] = [
        `*PO Approved by ${userName} (Accounts)*`,
        '',
        `PO No: ${data.poNumber}`,
        '',
        `Amount: ₹${data.grandTotal}`,
        '',
        `After TDS (${data.tdsPercentage || '0'}%): ₹${data.amountAfterTds || 'N/A'}`,
        `Party: ${data.sellerName || 'N/A'}`,
      ];
      if (poUrl) {
        lines.push('', `View in TMS: ${poUrl}`);
      }

      const text = lines.join('\n');
      await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
    } catch (err) {
      this.logger.warn(`Failed to send PO approval notification: ${err}`);
    }
  }

  async notifyVwoApproved(data: VwoApprovalNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.approvedBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const vwoUrl = await this.buildDirectVwoAppUrl(data.vendorWorkOrderId);
      const lines: string[] = [
        `*WO Approved by ${userName} (Accounts)*`,
        '',
        `WO No: ${data.woNumber}`,
        '',
        `Amount: ₹${data.grandTotal}`,
        '',
        `After TDS (${data.tdsPercentage || '0'}%): ₹${data.amountAfterTds || 'N/A'}`,
        `Party: ${data.sellerName || 'N/A'}`,
      ];
      if (vwoUrl) {
        lines.push('', `View in TMS: ${vwoUrl}`);
      }

      const text = lines.join('\n');
      await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
    } catch (err) {
      this.logger.warn(`Failed to send VWO approval notification: ${err}`);
    }
  }

  private async buildDirectSiAppUrl(saleInvoiceId?: number | null): Promise<string | null> {
    if (!saleInvoiceId) return null;
    const relativePath = `/operations/si/${saleInvoiceId}/approval`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    if (typeof (this.publicLink as any)?.buildAppShortUrl === 'function') {
      try {
        const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'si-tl-approval');
        if (shortUrl) return shortUrl;
      } catch (err) {
        this.logger.warn(`Failed to build short SI approval URL: ${err}`);
      }
    }
    return fallbackUrl;
  }

  async notifySiCreated(data: SiCreatedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.createdBy))
        .limit(1);
      const userName = user?.name ?? 'Unknown';
      const siUrl = await this.buildDirectSiAppUrl(data.saleInvoiceId);
      const tenderOrProject = [data.tenderNo, data.tenderName].filter(Boolean).join(' - ') || data.projectName || 'N/A';
      const lines: string[] = [
        `*New Sale Invoice Raised — TL Approval Required*`,
        '',
        `Invoice No: ${data.invoiceNumber}`,
        '',
        `Tender / Project: ${tenderOrProject}`,
        `Customer: ${data.buyerName || 'N/A'}`,
        '',
        `Grand Total: ₹${data.grandTotal}`,
        '',
        `Raised By: ${userName}`,
      ];
      if (siUrl) lines.push(`Review PDF & Approve: ${siUrl}`);
      else lines.push('Kindly review and approve in TMS.');
      await this.sendToTargets(lines.join('\n'), { type: 'group', group: GROUPS.SI });
    } catch (err) {
      this.logger.warn(`Failed to send SI created notification: ${err}`);
    }
  }

  async notifySiTlDecision(data: SiTlDecisionNotificationData): Promise<void> {
    try {
      const [actor] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.actedBy))
        .limit(1);
      const actorName = actor?.name ?? 'Team Leader';
      const siUrl = await this.buildDirectSiAppUrl(data.saleInvoiceId);

      if (data.tlStatus === 1) {
        const { tag, jid } = await this.resolveAccountsApproverMention();
        const lines: string[] = [
          `*Sale Invoice Approved by ${actorName}*`,
          '',
          `${tag} Accounts approval requested.`,
          '',
          `Invoice No: ${data.invoiceNumber}`,
          '',
          `Amount: ₹${data.grandTotal}`,
          `Customer: ${data.buyerName || 'N/A'}`,
        ];
        if (siUrl) lines.push('', `View in TMS: ${siUrl}`);
        await this.sendToTargets(lines.join('\n'), { type: 'group', group: GROUPS.SI }, [jid]);
      } else if (data.tlStatus === 3) {
        const lines: string[] = [
          `*Sale Invoice Edit Requested by Team Leader*`,
          `Invoice No: ${data.invoiceNumber}`,
          `Project: ${data.projectName || 'N/A'}`,
          `Customer: ${data.buyerName || 'N/A'}`,
          `Grand Total: ₹${data.grandTotal}`,
          `Requested By: ${actorName}`,
        ];
        if (data.editFields && data.editFields.length > 0) {
          lines.push('Requested Changes:');
          for (const ef of data.editFields) {
            lines.push(`- ${ef.label || ef.field}: "${ef.oldValue || '—'}" → "${ef.newValue}"${ef.remark ? ` (${ef.remark})` : ''}`);
          }
        } else if (data.tlComment) {
          lines.push(`Details: ${data.tlComment}`);
        }
        if (siUrl) lines.push(`View in TMS: ${siUrl}`);
        await this.sendToTargets(lines.join('\n'), { type: 'group', group: GROUPS.SI });
      } else {
        const lines: string[] = [
          `*Sale Invoice Rejected by Team Leader*`,
          '',
          `Invoice No: ${data.invoiceNumber}`,
          '',
          `Project: ${data.projectName || 'N/A'}`,
          `Customer: ${data.buyerName || 'N/A'}`,
          '',
          `Grand Total: ₹${data.grandTotal}`,
          `Rejected By: ${actorName}`,
          `Reason: ${data.tlComment || 'N/A'}`,
        ];
        if (data.rejectionFields && data.rejectionFields.length > 0) {
          lines.push('', 'Rejected Fields:');
          for (const rf of data.rejectionFields) {
            lines.push(`- ${rf.label || rf.field}: ${rf.remark}`);
          }
        }
        if (siUrl) lines.push('', `View in TMS: ${siUrl}`);
        await this.sendToTargets(lines.join('\n'), { type: 'group', group: GROUPS.SI });
      }
    } catch (err) {
      this.logger.warn(`Failed to send SI TL decision notification: ${err}`);
    }
  }

  async notifySiApproved(data: SiApprovalNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.approvedBy))
        .limit(1);
      const userName = user?.name ?? 'Unknown';
      const siUrl = await this.buildDirectSiAppUrl(data.saleInvoiceId);
      const lines: string[] = [
        `*Sale Invoice Approved by ${userName} (Accounts)*`,
        '',
        `Invoice No: ${data.invoiceNumber}`,
        '',
        `Amount: ₹${data.grandTotal}`,
        `Customer: ${data.buyerName || 'N/A'}`,
      ];
      if (siUrl) lines.push('', `View in TMS: ${siUrl}`);
      await this.sendToTargets(lines.join('\n'), { type: 'group', group: GROUPS.SI });
    } catch (err) {
      this.logger.warn(`Failed to send SI approval notification: ${err}`);
    }
  }

  async notifySiRejected(data: SiRejectedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.rejectedBy))
        .limit(1);
      const userName = user?.name ?? 'Unknown';
      const siUrl = await this.buildDirectSiAppUrl(data.saleInvoiceId);
      const lines: string[] = [
        `*Sale Invoice Rejected by ${userName}*`,
        '',
        `Invoice No: ${data.invoiceNumber}`,
        '',
        `Amount: ₹${data.grandTotal}`,
        `Customer: ${data.buyerName || 'N/A'}`,
        '',
        `Reason: ${data.remark || 'N/A'}`,
      ];
      if (siUrl) lines.push('', `View in TMS: ${siUrl}`);
      await this.sendToTargets(lines.join('\n'), { type: 'group', group: GROUPS.SI });
    } catch (err) {
      this.logger.warn(`Failed to send SI rejected notification: ${err}`);
    }
  }

  async notifySiUpdated(data: SiUpdatedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.updatedBy))
        .limit(1);
      const userName = user?.name ?? 'Unknown';
      const siUrl = await this.buildDirectSiAppUrl(data.saleInvoiceId);
      const lines: string[] = [
        `*Sale Invoice Updated — TL Approval Required* @${userName}`,
        '',
        `Invoice No: ${data.invoiceNumber}`,
        '',
        `Customer: ${data.buyerName || 'N/A'}`,
      ];
      if (data.projectName) lines.push(`Project: ${data.projectName}`);
      if (data.grandTotal != null) lines.push('', `Grand Total: ₹${data.grandTotal}`);
      if (siUrl) lines.push('', `Review PDF & Approve: ${siUrl}`);
      await this.sendToTargets(lines.join('\n'), { type: 'group', group: GROUPS.SI });
    } catch (err) {
      this.logger.warn(`Failed to send SI updated notification: ${err}`);
    }
  }

  private async buildDirectDcAppUrl(deliveryChallanId?: number | null): Promise<string | null> {
    if (!deliveryChallanId) return null;
    const relativePath = `/operations/delivery-challans/${deliveryChallanId}`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    if (typeof (this.publicLink as any)?.buildAppShortUrl === 'function') {
      try {
        const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'dc-review');
        if (shortUrl) return shortUrl;
      } catch (err) {
        this.logger.warn(`Failed to build short DC URL: ${err}`);
      }
    }
    return fallbackUrl;
  }

  private async sendDcNotification(text: string, mentions?: string[]): Promise<void> {
    const group = GROUPS.SI;
    if (!group) {
      this.logger.warn('Delivery challan notification group is not configured; skipping notification');
      return;
    }
    await this.sendToTargets(text, { type: 'group', group }, mentions);
  }

  async notifyDcCreated(data: DcCreatedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.createdBy))
        .limit(1);
      const userName = user?.name ?? 'Unknown';
      const dcUrl = await this.buildDirectDcAppUrl(data.deliveryChallanId);
      const lines: string[] = [
        '*New Delivery Challan Raised — TL Approval Required*',
        '',
        `Delivery Challan No: ${data.challanNumber}`,
        '',
        `Project: ${data.projectName || 'N/A'}`,
        `Customer: ${data.buyerName || 'N/A'}`,
        '',
        `Grand Total: ₹${data.grandTotal}`,
        '',
        `Raised By: ${userName}`,
      ];
      if (dcUrl) lines.push(`Review the delivery challan: ${dcUrl}`);
      else lines.push('Kindly review and approve in TMS.');
      await this.sendDcNotification(lines.join('\n'));
    } catch (err) {
      this.logger.warn(`Failed to send delivery challan created notification: ${err}`);
    }
  }

  async notifyDcTlDecision(data: DcTlDecisionNotificationData): Promise<void> {
    try {
      const [actor] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.actedBy))
        .limit(1);
      const actorName = actor?.name ?? 'Team Leader';
      const dcUrl = await this.buildDirectDcAppUrl(data.deliveryChallanId);

      if (data.tlStatus === 1) {
        const { tag, jid } = await this.resolveAccountsApproverMention();
        const lines: string[] = [
          `*Delivery Challan Approved by ${actorName}*`,
          '',
          `${tag} Accounts approval requested.`,
          '',
          `Delivery Challan No: ${data.challanNumber}`,
          '',
          `Amount: ₹${data.grandTotal}`,
          `Customer: ${data.buyerName || 'N/A'}`,
        ];
        if (dcUrl) lines.push('', `View in TMS: ${dcUrl}`);
        await this.sendDcNotification(lines.join('\n'), [jid]);
      } else if (data.tlStatus === 3) {
        const lines: string[] = [
          `*Delivery Challan Edit Requested by Team Leader*`,
          `Delivery Challan No: ${data.challanNumber}`,
          `Project: ${data.projectName || 'N/A'}`,
          `Customer: ${data.buyerName || 'N/A'}`,
          `Grand Total: ₹${data.grandTotal}`,
          `Requested By: ${actorName}`,
        ];
        if (data.editFields && data.editFields.length > 0) {
          lines.push('Requested Changes:');
          for (const ef of data.editFields) {
            lines.push(`- ${ef.label || ef.field}: "${ef.oldValue || '—'}" → "${ef.newValue}"${ef.remark ? ` (${ef.remark})` : ''}`);
          }
        } else if (data.tlComment) {
          lines.push(`Details: ${data.tlComment}`);
        }
        if (dcUrl) lines.push(`View in TMS: ${dcUrl}`);
        await this.sendDcNotification(lines.join('\n'));
      } else {
        const lines: string[] = [
          `*Delivery Challan Rejected by Team Leader*`,
          '',
          `Delivery Challan No: ${data.challanNumber}`,
          '',
          `Project: ${data.projectName || 'N/A'}`,
          `Customer: ${data.buyerName || 'N/A'}`,
          '',
          `Grand Total: ₹${data.grandTotal}`,
          `Rejected By: ${actorName}`,
          `Reason: ${data.tlComment || 'N/A'}`,
        ];
        if (data.rejectionFields && data.rejectionFields.length > 0) {
          lines.push('', 'Rejected Fields:');
          for (const rf of data.rejectionFields) {
            lines.push(`- ${rf.label || rf.field}: ${rf.remark}`);
          }
        }
        if (dcUrl) lines.push('', `View in TMS: ${dcUrl}`);
        await this.sendDcNotification(lines.join('\n'));
      }
    } catch (err) {
      this.logger.warn(`Failed to send delivery challan TL decision notification: ${err}`);
    }
  }

  async notifyDcApproved(data: DcApprovalNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.approvedBy))
        .limit(1);
      const userName = user?.name ?? 'Unknown';
      const dcUrl = await this.buildDirectDcAppUrl(data.deliveryChallanId);
      const lines: string[] = [
        `*Delivery Challan Approved by ${userName} (Accounts)*`,
        '',
        `Delivery Challan No: ${data.challanNumber}`,
        '',
        `Amount: ₹${data.grandTotal}`,
        `Customer: ${data.buyerName || 'N/A'}`,
      ];
      if (dcUrl) lines.push('', `View in TMS: ${dcUrl}`);
      await this.sendDcNotification(lines.join('\n'));
    } catch (err) {
      this.logger.warn(`Failed to send delivery challan approval notification: ${err}`);
    }
  }

  async notifyDcRejected(data: DcRejectedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.rejectedBy))
        .limit(1);
      const userName = user?.name ?? 'Unknown';
      const dcUrl = await this.buildDirectDcAppUrl(data.deliveryChallanId);
      const lines: string[] = [
        `*Delivery Challan Rejected by ${userName}*`,
        '',
        `Delivery Challan No: ${data.challanNumber}`,
        '',
        `Amount: ₹${data.grandTotal}`,
        `Customer: ${data.buyerName || 'N/A'}`,
        '',
        `Reason: ${data.remark || 'N/A'}`,
      ];
      if (dcUrl) lines.push('', `View in TMS: ${dcUrl}`);
      await this.sendDcNotification(lines.join('\n'));
    } catch (err) {
      this.logger.warn(`Failed to send delivery challan rejected notification: ${err}`);
    }
  }

  async notifyDcUpdated(data: DcUpdatedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.updatedBy))
        .limit(1);
      const userName = user?.name ?? 'Unknown';
      const dcUrl = await this.buildDirectDcAppUrl(data.deliveryChallanId);
      const lines: string[] = [
        `*Delivery Challan Updated — TL Approval Required* @${userName}`,
        '',
        `Delivery Challan No: ${data.challanNumber}`,
        '',
        `Customer: ${data.buyerName || 'N/A'}`,
      ];
      if (data.projectName) lines.push(`Project: ${data.projectName}`);
      if (data.grandTotal != null) lines.push('', `Grand Total: ₹${data.grandTotal}`);
      if (dcUrl) lines.push('', `Review the delivery challan: ${dcUrl}`);
      await this.sendDcNotification(lines.join('\n'));
    } catch (err) {
      this.logger.warn(`Failed to send delivery challan updated notification: ${err}`);
    }
  }

  private async buildDirectPoAppUrl(purchaseOrderId?: number | null): Promise<string | null> {
    if (!purchaseOrderId) return null;
    const relativePath = `/operations/po/${purchaseOrderId}/approval`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    if (typeof (this.publicLink as any)?.buildAppShortUrl === 'function') {
      try {
        const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'po-tl-approval');
        if (shortUrl) return shortUrl;
      } catch (err) {
        this.logger.warn(`Failed to build short PO approval URL: ${err}`);
      }
    }
    return fallbackUrl;
  }

  private async buildDirectVwoAppUrl(vendorWorkOrderId?: number | null): Promise<string | null> {
    if (!vendorWorkOrderId) return null;
    const relativePath = `/operations/wo/${vendorWorkOrderId}/approval`;
    const baseUrl = (
      process.env.PUBLIC_APP_URL ||
      process.env.FRONTEND_URL ||
      'http://localhost:5173'
    ).replace(/\/+$/, '');
    const fallbackUrl = `${baseUrl}${relativePath}`;

    if (typeof (this.publicLink as any)?.buildAppShortUrl === 'function') {
      try {
        const shortUrl = await this.publicLink.buildAppShortUrl(relativePath, 'wo-tl-approval');
        if (shortUrl) return shortUrl;
      } catch (err) {
        this.logger.warn(`Failed to build short VWO approval URL: ${err}`);
      }
    }
    return fallbackUrl;
  }

  async notifyPoCreated(data: PoCreatedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({
          name: users.name,
          primaryTeamId: users.primaryTeamId,
          team: users.team,
        })
        .from(users)
        .where(eq(users.id, data.createdBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const poUrl = await this.buildDirectPoAppUrl(data.purchaseOrderId);
      const tenderOrProject =
        [data.tenderNo, data.tenderName].filter(Boolean).join(' - ') ||
        data.projectName ||
        'N/A';

      const lines: string[] = [
        `*New PO Raised — TL Approval Required*`,
        '',
        `PO No: ${data.poNumber}`,
        '',
        `Tender / Project: ${tenderOrProject}`,
        `Vendor: ${data.sellerName || 'N/A'}`,
        '',
        `Grand Total: ₹${data.grandTotal}`,
        '',
        `Raised By: ${userName}`,
      ];

      if (poUrl) {
        lines.push(`Review PDF & Approve: ${poUrl}`);
      } else {
        lines.push(`Kindly review and approve in TMS.`);
      }

      const text = lines.join('\n');
      await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
    } catch (err) {
      this.logger.warn(`Failed to send PO created notification: ${err}`);
    }
  }

  /** WhatsApp mention (tag + JID) for the Accounts PO approver, via the shared JID resolver. */
  private async resolveAccountsApproverMention(): Promise<{ tag: string; jid: string }> {
    let jid: string | null = null;
    try {
      jid = await this.jidResolver.toJid(ACCOUNTS_APPROVER_USER_ID);
    } catch (err) {
      this.logger.warn(`Failed to resolve Accounts approver JID: ${err}`);
    }
    jid ??= ACCOUNTS_APPROVER_FALLBACK_JID;
    return { tag: `@${jid.split('@')[0]}`, jid };
  }

  async notifyPoTlDecision(data: PoTlDecisionNotificationData): Promise<void> {
    try {
      const [actor] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.actedBy))
        .limit(1);

      const actorName = actor?.name ?? 'Team Leader';
      const poUrl = await this.buildDirectPoAppUrl(data.purchaseOrderId);

      if (data.tlStatus === 1) {
        const { tag, jid } = await this.resolveAccountsApproverMention();

        const lines: string[] = [
          `*PO Approved by ${actorName}*`,
          '',
          `${tag} Accounts approval requested.`,
          '',
          `PO No: ${data.poNumber}`,
          '',
          `Amount: ₹${data.grandTotal}`,
        ];
        // TDS is only entered when the Accounts team approves, so it must never
        // appear in the TL-approval handoff message.
        lines.push(`Party: ${data.sellerName || 'N/A'}`);
        if (poUrl) {
          lines.push('', `View in TMS: ${poUrl}`);
        }

        const text = lines.join('\n');
        await this.sendToTargets(
          text,
          { type: 'group', group: GROUPS.POVWO },
          [jid],
        );
      } else if (data.tlStatus === 3) {
        const lines: string[] = [
          `*PO Edit Requested by Team Leader*`,
          `PO No: ${data.poNumber}`,
          `Project: ${data.projectName || 'N/A'}`,
          `Vendor: ${data.sellerName || 'N/A'}`,
          `Grand Total: ₹${data.grandTotal}`,
          `Requested By: ${actorName}`,
        ];
        if (data.editFields && data.editFields.length > 0) {
          lines.push(`Requested Changes:`);
          for (const ef of data.editFields) {
            lines.push(
              `- ${ef.label || ef.field}: "${ef.oldValue || '—'}" → "${ef.newValue}"${ef.remark ? ` (${ef.remark})` : ''}`
            );
          }
        } else if (data.tlComment) {
          lines.push(`Details: ${data.tlComment}`);
        }
        if (poUrl) {
          lines.push(`View in TMS: ${poUrl}`);
        }

        const text = lines.join('\n');
        await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
      } else {
        const lines: string[] = [
          `*PO Rejected by Team Leader*`,
          '',
          `PO No: ${data.poNumber}`,
          '',
          `Project: ${data.projectName || 'N/A'}`,
          `Vendor: ${data.sellerName || 'N/A'}`,
          '',
          `Grand Total: ₹${data.grandTotal}`,
          `Rejected By: ${actorName}`,
          `Reason: ${data.tlComment || 'N/A'}`,
        ];
        if (data.rejectionFields && data.rejectionFields.length > 0) {
          lines.push('', 'Rejected Fields:');
          for (const rf of data.rejectionFields) {
            lines.push(`- ${rf.label || rf.field}: ${rf.remark}`);
          }
        }
        if (poUrl) {
          lines.push('', `View in TMS: ${poUrl}`);
        }

        const text = lines.join('\n');
        await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
      }
    } catch (err) {
      this.logger.warn(`Failed to send PO TL decision notification: ${err}`);
    }
  }

  async notifyPoRejected(data: PoRejectedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.rejectedBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const poUrl = await this.buildDirectPoAppUrl(data.purchaseOrderId);
      const lines: string[] = [
        `*PO Rejected by ${userName}*`,
        '',
        `PO No: ${data.poNumber}`,
        '',
        `Amount: ₹${data.grandTotal}`,
        `Party: ${data.sellerName || 'N/A'}`,
        '',
        `Reason: ${data.remark || 'N/A'}`,
      ];
      if (poUrl) {
        lines.push('', `View in TMS: ${poUrl}`);
      }

      const text = lines.join('\n');
      await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
    } catch (err) {
      this.logger.warn(`Failed to send PO rejected notification: ${err}`);
    }
  }

  async notifyPoUpdated(data: PoUpdatedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.updatedBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const poUrl = await this.buildDirectPoAppUrl(data.purchaseOrderId);

      const lines: string[] = [
        `*PO Updated — TL Approval Required* @${userName}`,
        '',
        `PO No: ${data.poNumber}`,
        '',
        `Vendor: ${data.sellerName || 'N/A'}`,
      ];
      if (data.projectName) {
        lines.push(`Project: ${data.projectName}`);
      }
      if (data.grandTotal != null) {
        lines.push('', `Grand Total: ₹${data.grandTotal}`);
      }
      if (poUrl) {
        lines.push('', `Review PDF & Approve: ${poUrl}`);
      }

      const text = lines.join('\n');
      await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
    } catch (err) {
      this.logger.warn(`Failed to send PO updated notification: ${err}`);
    }
  }

  async notifyVwoCreated(data: VwoCreatedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.createdBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const vwoUrl = await this.buildDirectVwoAppUrl(data.vendorWorkOrderId);
      const tenderOrProject =
        [data.tenderNo, data.tenderName].filter(Boolean).join(' - ') ||
        data.projectName ||
        'N/A';

      const lines: string[] = [
        `*New WO Raised — TL Approval Required*`,
        '',
        `WO No: ${data.woNumber}`,
        '',
        `Tender / Project: ${tenderOrProject}`,
        `Vendor: ${data.sellerName || 'N/A'}`,
        '',
        `Grand Total: ₹${data.grandTotal}`,
        '',
        `Raised By: ${userName}`,
      ];

      if (vwoUrl) {
        lines.push(`Review PDF & Approve: ${vwoUrl}`);
      } else {
        lines.push(`Kindly review and approve in TMS.`);
      }

      const text = lines.join('\n');
      await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
    } catch (err) {
      this.logger.warn(`Failed to send VWO created notification: ${err}`);
    }
  }

  async notifyVwoTlDecision(data: VwoTlDecisionNotificationData): Promise<void> {
    try {
      const [actor] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.actedBy))
        .limit(1);

      const actorName = actor?.name ?? 'Team Leader';
      const vwoUrl = await this.buildDirectVwoAppUrl(data.vendorWorkOrderId);

      if (data.tlStatus === 1) {
        const { tag, jid } = await this.resolveAccountsApproverMention();

        const lines: string[] = [
          `*WO Approved by ${actorName}*`,
          '',
          `${tag} Accounts approval requested.`,
          '',
          `WO No: ${data.woNumber}`,
          '',
          `Amount: ₹${data.grandTotal}`,
        ];
        if (data.tdsPercentage != null && data.amountAfterTds != null) {
          lines.push(`After TDS (${data.tdsPercentage}%): ₹${data.amountAfterTds}`);
        }
        lines.push(`Party: ${data.sellerName || 'N/A'}`);
        if (vwoUrl) {
          lines.push('', `View in TMS: ${vwoUrl}`);
        }

        const text = lines.join('\n');
        await this.sendToTargets(
          text,
          { type: 'group', group: GROUPS.POVWO },
          [jid],
        );
      } else if (data.tlStatus === 3) {
        const lines: string[] = [
          `*WO Edit Requested by Team Leader*`,
          `WO No: ${data.woNumber}`,
          `Project: ${data.projectName || 'N/A'}`,
          `Vendor: ${data.sellerName || 'N/A'}`,
          `Grand Total: ₹${data.grandTotal}`,
          `Requested By: ${actorName}`,
        ];
        if (data.editFields && data.editFields.length > 0) {
          lines.push(`Requested Changes:`);
          for (const ef of data.editFields) {
            lines.push(
              `- ${ef.label || ef.field}: "${ef.oldValue || '—'}" → "${ef.newValue}"${ef.remark ? ` (${ef.remark})` : ''}`
            );
          }
        } else if (data.tlComment) {
          lines.push(`Details: ${data.tlComment}`);
        }
        if (vwoUrl) {
          lines.push(`View in TMS: ${vwoUrl}`);
        }

        const text = lines.join('\n');
        await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
      } else {
        const lines: string[] = [
          `*WO Rejected by Team Leader*`,
          '',
          `WO No: ${data.woNumber}`,
          '',
          `Project: ${data.projectName || 'N/A'}`,
          `Vendor: ${data.sellerName || 'N/A'}`,
          '',
          `Grand Total: ₹${data.grandTotal}`,
          `Rejected By: ${actorName}`,
          `Reason: ${data.tlComment || 'N/A'}`,
        ];
        if (data.rejectionFields && data.rejectionFields.length > 0) {
          lines.push('', 'Rejected Fields:');
          for (const rf of data.rejectionFields) {
            lines.push(`- ${rf.label || rf.field}: ${rf.remark}`);
          }
        }
        if (vwoUrl) {
          lines.push('', `View in TMS: ${vwoUrl}`);
        }

        const text = lines.join('\n');
        await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
      }
    } catch (err) {
      this.logger.warn(`Failed to send VWO TL decision notification: ${err}`);
    }
  }

  async notifyVwoRejected(data: VwoRejectedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.rejectedBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const vwoUrl = await this.buildDirectVwoAppUrl(data.vendorWorkOrderId);
      const lines: string[] = [
        `*WO Rejected by ${userName}*`,
        '',
        `WO No: ${data.woNumber}`,
        '',
        `Amount: ₹${data.grandTotal}`,
        `Party: ${data.sellerName || 'N/A'}`,
        '',
        `Reason: ${data.remark || 'N/A'}`,
      ];
      if (vwoUrl) {
        lines.push('', `View in TMS: ${vwoUrl}`);
      }

      const text = lines.join('\n');
      await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
    } catch (err) {
      this.logger.warn(`Failed to send VWO rejected notification: ${err}`);
    }
  }

  async notifyVwoUpdated(data: VwoUpdatedNotificationData): Promise<void> {
    try {
      const [user] = await this.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, data.updatedBy))
        .limit(1);

      const userName = user?.name ?? 'Unknown';
      const vwoUrl = await this.buildDirectVwoAppUrl(data.vendorWorkOrderId);

      const lines: string[] = [
        `*WO Updated — TL Approval Required* @${userName}`,
        '',
        `WO No: ${data.woNumber}`,
        '',
        `Vendor: ${data.sellerName || 'N/A'}`,
      ];
      if (data.projectName) {
        lines.push(`Project: ${data.projectName}`);
      }
      if (data.grandTotal != null) {
        lines.push('', `Grand Total: ₹${data.grandTotal}`);
      }
      if (vwoUrl) {
        lines.push('', `Review PDF & Approve: ${vwoUrl}`);
      }

      const text = lines.join('\n');
      await this.sendToTargets(text, { type: 'group', group: GROUPS.POVWO });
    } catch (err) {
      this.logger.warn(`Failed to send VWO updated notification: ${err}`);
    }
  }

  async notifyWoBasicDetailsCreated(data: WoBasicDetailsCreatedData): Promise<void> {
    await this.sendWoBasicDetailsMessage({
      data,
      header: `Congrats!! We got new  Work Order (PO) From ${data.organizationName || 'N/A'}.`,
      event: 'New Work Order (PO)',
      actorLabel: 'Created by',
    });
  }

  async notifyWoBasicDetailsUpdated(data: WoBasicDetailsUpdatedData): Promise<void> {
    await this.sendWoBasicDetailsMessage({
      data,
      header: `Work Order (PO) has been updated from ${data.organizationName || 'N/A'}.`,
      event: 'Work Order (PO) Updated',
      actorLabel: 'Updated by',
    });
  }

  async notifyWoBasicDetailsRevised(data: WoBasicDetailsRevisedData): Promise<void> {
    const extraLines = [
      `- Revision: ${data.revisionNumber}`,
      `- Notes: ${data.revisionNotes || 'N/A'}`,
    ];
    await this.sendWoBasicDetailsMessage({
      data,
      header: `Work Order (PO) has been revised (Rev ${data.revisionNumber}) from ${data.organizationName || 'N/A'}.`,
      event: 'Work Order (PO) Revised',
      extraLines,
      actorLabel: 'Revised by',
    });
  }

  private async sendWoBasicDetailsMessage(options: {
    data: WoBasicDetailsCreatedData;
    header: string;
    event: string;
    actorLabel: string;
    extraLines?: string[];
  }): Promise<void> {
    const { data, header, event, actorLabel, extraLines } = options;

    let detailsUrl: string | undefined;
    try {
      detailsUrl = await this.publicLink.buildUrl({
        type: 'wobd',
        id: data.woBasicDetailId,
        event,
      });
    } catch (linkError) {
      this.logger.warn(
        `Failed to build public WO basic details link for WO basic detail ${data.woBasicDetailId}: ${linkError instanceof Error ? linkError.message : String(linkError)}`,
      );
    }

    const formattedValue =
      data.woValuePreGst != null && data.woValuePreGst !== ''
        ? `₹${Number(data.woValuePreGst).toLocaleString('en-IN')}`
        : 'N/A';

    const lines: string[] = [
      header,
      `- Project Name: ${data.projectName || 'N/A'}`,
      `- Project Code: ${data.projectCode || 'N/A'}`,
      `- Value (preGST): ${formattedValue}`,
    ];
    if (data.actorName) {
      lines.push(`- ${actorLabel}: ${data.actorName}`);
    }
    if (data.teamMemberName) {
      lines.push(`- TE Name: ${data.teamMemberName}`);
    }
    if (extraLines?.length) {
      lines.push(...extraLines);
    }
    if (detailsUrl) {
      lines.push(`View full details. ${detailsUrl}`);
    }

    const text = lines.join('\n');
    await this.sendToTargets(text, { type: 'group', group: GROUPS.WORKORDER });
  }

  async notifyHoWarehouseIn(data: HoWarehouseInNotificationData): Promise<void> {
    if (!data.items || data.items.length === 0) return;

    try {
      let addedBy = data.createdByName?.trim() || null;
      if (!addedBy && data.createdBy) {
        const [user] = await this.db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, data.createdBy))
          .limit(1);
        addedBy = user?.name ?? null;
      }

      const warehouseLabel = (wh: 'HO' | 'Project') =>
        wh === 'Project' ? 'HO Project WH' : 'HO Central WH';

      const uniqueWarehouses = [...new Set(data.items.map((item) => warehouseLabel(item.warehouse)))];
      const timestamp = data.recordedAt ? new Date(data.recordedAt) : new Date();
      const istTime = timestamp.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });

      const formatInr = (value: number) =>
        `₹${Number(value ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

      const formatQty = (value: number) =>
        Number(value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

      const lines: string[] = [
        `*HO Warehouse - Stock IN*`,
        '',
        ...(data.plNumber ? [`PL No: ${data.plNumber}`] : []),
        ...(data.partyLabel ? [`From: ${data.partyLabel}`] : []),
        `Warehouse: ${uniqueWarehouses.join(', ')}`,
        `Date/Time: ${istTime} IST`,
      ];

      if (data.items.length > 1) {
        lines.push(`Items Added: ${data.items.length}`);
      }

      lines.push('');

      data.items.forEach((item, index) => {
        const prefix = data.items.length > 1 ? `${index + 1}. ` : '';
        lines.push(`${prefix}${item.itemCodeLabel} — ${item.itemDescription}`);
        const qtyLine =
          item.updatedBalance != null
            ? `   Qty IN: ${formatQty(item.qty)} (Balance: ${formatQty(item.updatedBalance)})`
            : `   Qty IN: ${formatQty(item.qty)}`;
        lines.push(qtyLine);
        lines.push(`   Amount: ${formatInr(item.amount)}`);
        const makeModel = [item.make?.trim(), item.model?.trim()].filter(Boolean).join(' / ');
        if (makeModel) {
          lines.push(`   Make / Model: ${makeModel}`);
        }
        if (item.remark?.trim()) {
          lines.push(`   Remark: ${item.remark.trim()}`);
        }
        if (index < data.items.length - 1) {
          lines.push('');
        }
      });

      lines.push('');
      lines.push(`Added By: ${addedBy || 'Unknown'}`);

      const baseUrl = (
        process.env.PUBLIC_APP_URL ||
        process.env.FRONTEND_URL ||
        'http://localhost:5173'
      ).replace(/\/+$/, '');
      lines.push(`View Packaging List: ${baseUrl}/shared/item-entry/today`);

      const text = lines.join('\n');
      this.logger.log(`Attempting HOSTORE WhatsApp send -> ${GROUPS.HOSTORE} (${data.items.length} item${data.items.length === 1 ? '' : 's'})`);
      await this.sendToTargets(text, { type: 'group', group: GROUPS.HOSTORE });
      this.logger.log(`HOSTORE WhatsApp notification sent successfully -> ${GROUPS.HOSTORE}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const stack = err instanceof Error ? err.stack : undefined;
      this.logger.error(`HOSTORE WhatsApp notification failed -> ${GROUPS.HOSTORE}: ${message}`, stack);
    }
  }
}

// The class callers inject keeps its original name; it now only enqueues a job
// for the sender above. Re-exported from here so every existing import path and
// every notification payload type stay valid.
export { OperationNotificationService } from './operation-notification.facade';
