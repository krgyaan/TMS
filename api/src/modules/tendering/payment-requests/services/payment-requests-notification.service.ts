import { couriers, emailLogs, emdResponsibility, projects, teams, tenderInfos, users } from '@/db/schemas';
import { AppLogger } from '@/logger/app-logger.service';
import { EmailService } from '@/modules/email/email.service';
import { RecipientResolver } from '@/modules/email/recipient.resolver';
import { RecipientSource } from '@/modules/email/dto/send-email.dto';
import { PdfGeneratorService } from '@/modules/pdf/pdf-generator.service';
import { DocxService } from '@/modules/docx/docx.service';
import type { DbInstance } from '@db';
import { DRIZZLE } from '@db/database.module';
import { instrumentBgDetails, instrumentChequeDetails, instrumentDdDetails, instrumentFdrDetails, instrumentTransferDetails, paymentInstruments, paymentRequests } from '@db/schemas/tendering/payment-requests.schema';
import { instrumentSuretyBondDetails } from '@db/schemas/tendering/instrument-surety-bond-details.schema';
import { woBasicDetails, woContacts } from '@db/schemas/operations';
import { tenderClients } from '@db/schemas/tendering/tender-info-sheet.schema';
import { otherContacts } from '@db/schemas/shared/other-contacts.schema';
import { BG_STATUSES } from '@/modules/tendering/payment-requests/constants/payment-request-statuses';
import { FILE_CONFIGS } from '@/modules/file-upload/config';
import { getIstDayBounds } from '@/utils/ist-date';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { differenceInDays } from 'date-fns';
import { and, eq, gte, isNull, lt, ne, notInArray, sql } from 'drizzle-orm';
import { copyFileSync, existsSync, mkdirSync } from 'fs';
import { extname, join } from 'path';

const BG_PURPOSE_LABELS: Record<string, string> = {
    ADVANCE_PAYMENT: 'Advance Payment',
    SECURITY_DEPOSIT: 'Security Deposit',
    SECURITY: 'Security Deposit',
    SECURITY_BOND_DEPOSIT: 'Security Bond/Deposit',
    COUNTER_GUARANTEE: 'Counter Guarantee',
    FINANCIAL: 'Financial',
    PERFORMANCE: 'Performance BG',
    PERFORMANCE_BG: 'Performance BG',
    PAYABLE: 'Other Payment',
    OTHER_PAYMENT: 'Other Payment',
    OTHER_SECURITY: 'Other Security',
};

const FDR_PURPOSE_LABELS: Record<string, string> = {
    EMD: 'EMD',
    SECURITY_DEPOSIT: 'Security Deposit',
    BANK_GUARANTEE: 'Bank Guarantee',
    OTHER_SECURITY: 'Other Security',
};

const formatFdrPurpose = (value: string | null | undefined, fallback = ''): string => {
    const raw = value?.trim();
    if (!raw) {
        return fallback;
    }

    const mapped = FDR_PURPOSE_LABELS[raw.toUpperCase()];
    if (mapped) {
        return mapped;
    }

    return raw
        .toLowerCase()
        .split(/[_\s]+/)
        .filter((word) => word.length > 0)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
};

const formatBgPurpose = (value: string | null | undefined, fallback: string): string => {
    const raw = value?.trim();
    if (!raw) {
        return fallback;
    }

    const mapped = BG_PURPOSE_LABELS[raw.toUpperCase()];
    if (mapped) {
        return mapped;
    }

    return raw
        .toLowerCase()
        .split(/[_\s]+/)
        .filter((word) => word.length > 0)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
};

@Injectable()
export class PaymentRequestsNotificationService {
    private readonly logger;

    constructor(
        private readonly appLogger: AppLogger,
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly emailService: EmailService,
        private readonly recipientResolver: RecipientResolver,
        private readonly pdfGenerator: PdfGeneratorService,
        private readonly docxService: DocxService,
        private readonly configService: ConfigService,
    ) {
        this.logger = this.appLogger.withContext(PaymentRequestsNotificationService.name);
    }

    private async getTenderTeamId(tenderId: number, requestedBy: number): Promise<number> {
        if (tenderId > 0) {
            const [tender] = await this.db
                .select({ team: tenderInfos.team })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, tenderId))
                .limit(1);
            return tender?.team || 1;
        }
        const [user] = await this.db
            .select({ team: users.team })
            .from(users)
            .where(eq(users.id, requestedBy))
            .limit(1);
        return user?.team || 2;
    }

    /**
     * Resolves the owning team for a payment request. Precedence:
     * tender team -> explicit request team -> project team -> requester team.
     *
     * Project-based requests (raised from the project dashboard) usually leave
     * payment_requests.team null, so the project's team is the correct source
     * for their Team Leader / CC recipients.
     */
    private async resolveRequestTeamId(request: {
        tenderId?: number | null;
        projectId?: number | null;
        team?: number | null;
        requestedBy?: number | null;
    }): Promise<number> {
        if (request.tenderId && request.tenderId > 0) {
            const [tender] = await this.db
                .select({ team: tenderInfos.team })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, request.tenderId))
                .limit(1);
            if (tender?.team) {
                return tender.team;
            }
        }

        if (request.team) {
            return request.team;
        }

        if (request.projectId) {
            const [project] = await this.db
                .select({ teamName: projects.teamName })
                .from(projects)
                .where(eq(projects.id, request.projectId))
                .limit(1);
            if (project?.teamName) {
                const [team] = await this.db
                    .select({ id: teams.id })
                    .from(teams)
                    .where(eq(teams.name, project.teamName))
                    .limit(1);
                if (team?.id) {
                    return team.id;
                }
            }
        }

        if (request.requestedBy) {
            const [user] = await this.db
                .select({ team: users.team })
                .from(users)
                .where(eq(users.id, request.requestedBy))
                .limit(1);
            if (user?.team) {
                return user.team;
            }
        }

        return request.tenderId && request.tenderId > 0 ? 1 : 2;
    }

    /**
     * Get responsible user by mode
     */
    private getFrontendUrl(): string {
        return this.configService.get<string>('app.publicAppUrl') || 'http://localhost:5173';
    }

    private readonly instrumentTypeMap: Record<string, string> = {
        DD: 'DD',
        FDR: 'FDR',
        BG: 'BG',
        CHEQUE: 'Cheque',
        'BANK TRANSFER': 'Bank Transfer',
        BANK_TRANSFER: 'Bank Transfer',
        PORTAL: 'Portal Payment',
        'PORTAL PAYMENT': 'Portal Payment',
        'SURETY BOND': 'Surety Bond',
    };

    private async getResponsibleUserEmailByMode(mode: string): Promise<string> {
        const dbType = this.instrumentTypeMap[mode];
        if (!dbType) {
            this.logger.warn(`No instrument type mapping for mode: ${mode}`);
            return 'kailash@volksenergie.in';
        }
        const [result] = await this.db
            .select({ email: users.email })
            .from(emdResponsibility)
            .leftJoin(users, eq(users.id, emdResponsibility.assignedUserId))
            .where(eq(emdResponsibility.instrumentType, dbType))
            .limit(1);
        return result?.email || 'kailash@volksenergie.in';
    }

    private async getResponsibleUserIdByMode(mode: string): Promise<number | null> {
        const dbType = this.instrumentTypeMap[mode];
        if (!dbType) return null;
        const [result] = await this.db
            .select({ userId: emdResponsibility.assignedUserId })
            .from(emdResponsibility)
            .where(eq(emdResponsibility.instrumentType, dbType))
            .limit(1);
        return result?.userId ?? null;
    }

    private formatDateDDMMYYYY = (dateStr: string | Date | null | undefined): string => {
        if (!dateStr) return '';
        try {
            const d = new Date(dateStr);
            const day = String(d.getDate()).padStart(2, '0');
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const year = d.getFullYear();
            return `${day}-${month}-${year}`;
        } catch {
            return String(dateStr);
        }
    };

    private formatDateDDMMYYYYSlash = (dateStr: string | Date | null | undefined): string => {
        return this.formatDateDDMMYYYY(dateStr).replace(/-/g, '/');
    };

    /**
     * Duration between two dates expressed as calendar months + remaining days,
     * e.g. "17 months 9 Days" for the Request Letter lien period.
     */
    private resolveLienPeriod = (
        start: Date | string | null | undefined,
        end: Date | string | null | undefined,
    ): { text: string; months: number; days: number } => {
        const fromDate = start ? new Date(start) : null;
        const toDate = end ? new Date(end) : null;
        if (!fromDate || !toDate || Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
            return { text: '', months: 0, days: 0 };
        }

        const from = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
        const to = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
        if (to.getTime() <= from.getTime()) {
            return { text: '0 Days', months: 0, days: 0 };
        }

        let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
        const anchor = new Date(from.getFullYear(), from.getMonth(), from.getDate());
        anchor.setMonth(anchor.getMonth() + months);
        if (anchor.getTime() > to.getTime()) {
            months -= 1;
            anchor.setTime(from.getTime());
            anchor.setMonth(anchor.getMonth() + months);
        }

        const days = Math.max(0, Math.round((to.getTime() - anchor.getTime()) / 86400000));
        const parts: string[] = [];
        if (months > 0) {
            parts.push(`${months} ${months === 1 ? 'month' : 'months'}`);
        }
        parts.push(`${days} ${days === 1 ? 'Day' : 'Days'}`);

        return { text: parts.join(' '), months, days };
    };

    /**
     * Split a value into fixed-width digit boxes. Digits are right-aligned and
     * the remaining leading boxes are left blank (e.g. amount field).
     */
    private rightAlignedDigits = (value: string | number, count: number): string[] => {
        const digits = String(value ?? '').replace(/\D/g, '');
        return digits
            .padStart(count, ' ')
            .slice(-count)
            .split('')
            .map((ch) => (ch === ' ' ? '' : ch));
    };

    /**
     * Split a value into fixed-width digit boxes, left-padded with zeros
     * (e.g. paise, months and days fields).
     */
    private zeroPaddedDigits = (value: string | number, count: number): string[] => {
        const digits = String(value ?? '').replace(/\D/g, '');
        return digits.padStart(count, '0').slice(-count).split('');
    };

    /**
     * Amount in Indian numbering words, e.g. "Four Thousand Eight Hundred
     * Twenty Seven Rupees Only".
     */
    private amountInIndianWords = (amount: number | string | null | undefined): string => {
        const value = Math.abs(Number(amount) || 0);
        const rupees = Math.floor(value);
        const paise = Math.round((value - rupees) * 100);

        const ones = [
            '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
            'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
            'Seventeen', 'Eighteen', 'Nineteen',
        ];
        const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

        const underHundred = (n: number): string =>
            n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
        const underThousand = (n: number): string =>
            n >= 100
                ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${underHundred(n % 100)}` : ''}`
                : underHundred(n);

        const grouped = (n: number): string => {
            if (!n) return '';
            const crore = Math.floor(n / 10000000);
            const lakh = Math.floor((n % 10000000) / 100000);
            const thousand = Math.floor((n % 100000) / 1000);
            const rest = n % 1000;
            return [
                crore ? `${grouped(crore)} Crore` : '',
                lakh ? `${underHundred(lakh)} Lakh` : '',
                thousand ? `${underHundred(thousand)} Thousand` : '',
                rest ? underThousand(rest) : '',
            ]
                .filter(Boolean)
                .join(' ');
        };

        const rupeeWords = rupees ? `${grouped(rupees)} Rupees` : 'Zero Rupees';
        const paiseWords = paise ? `${underHundred(paise)} Paise` : '';
        return paiseWords ? `${rupeeWords} and ${paiseWords} Only` : `${rupeeWords} Only`;
    };

    /**
     * Pre-fill values for the AU Small Finance Bank term-deposit form.
     */
    private buildFdrFormData = (
        amount: number | string | null | undefined,
        formDate: Date,
        expiry: Date | string | null | undefined,
    ): Record<string, unknown> => {
        const period = this.resolveLienPeriod(formDate, expiry);
        const amountValue = Number(amount) || 0;
        const rupees = Math.floor(Math.abs(amountValue));
        const paise = Math.round((Math.abs(amountValue) - rupees) * 100);

        return {
            branchName: 'Lajpat Nagar',
            dateDigits: this.rightAlignedDigits(this.formatDateDDMMYYYY(formDate), 8),
            datedDigits: this.rightAlignedDigits(this.formatDateDDMMYYYY(formDate), 8),
            amountRupeeDigits: this.rightAlignedDigits(rupees, 9),
            amountPaiseDigits: this.zeroPaddedDigits(paise, 2),
            amountWords: this.amountInIndianWords(amountValue),
            debitDigits: this.rightAlignedDigits('2502245699295242', 16),
            durationMonthDigits: this.zeroPaddedDigits(period.months, 2),
            durationDayDigits: this.zeroPaddedDigits(period.days, 2),
        };
    };

    
    private resolveBgDueDate(
        paymentReq: { type?: string | null; dueDate?: Date | string | null; createdAt?: Date | string | null },
        bgDetails: { bgNeeds?: string | null } | null | undefined,
        instrument: { courierAddressJson?: unknown } | null | undefined,
    ): Date | null {
        const requestDueDate = paymentReq.dueDate ? new Date(paymentReq.dueDate) : null;

        // The EMD form goes through the TMS path; the two dashboard forms send
        // type 'Other Than Tender'.
        if ((paymentReq.type || '') !== 'Other Than Tender') {
            return requestDueDate && !Number.isNaN(requestDueDate.getTime()) ? requestDueDate : null;
        }

        const hours = Number(bgDetails?.bgNeeds) || 0;
        const createdAt = paymentReq.createdAt ? new Date(paymentReq.createdAt) : null;

        const fromNeededIn =
            hours > 0 && createdAt && !Number.isNaN(createdAt.getTime())
                ? new Date(createdAt.getTime() + hours * 60 * 60 * 1000 + 2 * 24 * 60 * 60 * 1000)
                : null;

        const courierAddress = (instrument?.courierAddressJson ?? null) as Record<string, any> | null;
        const rawCourierDate = courierAddress?.delDate;
        const courierDelivery = rawCourierDate ? new Date(rawCourierDate) : null;

        const candidates = [fromNeededIn, courierDelivery].filter(
            (d): d is Date => !!d && !Number.isNaN(d.getTime()),
        );

        if (candidates.length > 0) {
            return candidates.reduce((latest, current) => (current > latest ? current : latest));
        }

        return requestDueDate && !Number.isNaN(requestDueDate.getTime()) ? requestDueDate : null;
    };

    /**
     * Parses `tender_infos.documents` and returns the main tender document.
     * Supports the structured shape { schemaVersion, mainTender, atc[], boq, otherDocuments[] }
     * and the legacy flat-array shape (index 0 = main tender).
     */
    private parseTenderMainDoc = (raw: string | null | undefined): string | null => {
        if (!raw || !raw.trim()) return null;

        const trimmed = raw.trim();

        try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) {
                const first = parsed.find((p) => typeof p === 'string' && p.trim().length > 0);
                return typeof first === 'string' ? first.trim() : null;
            }
            if (parsed && typeof parsed === 'object') {
                const main = (parsed as Record<string, any>).mainTender;
                return typeof main === 'string' && main.trim().length > 0 ? main.trim() : null;
            }
        } catch {
            // Not JSON — treat it as a plain path.
        }

        return trimmed;
    };

    /**
     * Second attachment of the BG creation mail.
     * Cascade: document uploaded in the BG dashboard form -> project WO draft ->
     * main tender document. Returns the paths plus the label for the mail line.
     */
    private async resolveBgSupportingDocs(
        paymentReq: { tenderId?: number | null; projectId?: number | null },
        bgDetails: { bgPo?: string | null } | null | undefined,
    ): Promise<{ paths: string[]; label: string }> {
        // 1) Document uploaded from the BG dashboard form.
        const uploaded = this.toAttachmentPaths(bgDetails?.bgPo).filter((path) =>
            this.resolveUploadAbsolutePath(path),
        );
        if (uploaded.length > 0) {
            return { paths: uploaded, label: 'Request Letter from Beneficiary' };
        }

        // 2) Project dashboard: the WO draft document stored on wo_basic_details.
        if (paymentReq.projectId) {
            const [project] = await this.db
                .select({ woBasicDetailId: projects.woBasicDetailId })
                .from(projects)
                .where(eq(projects.id, paymentReq.projectId))
                .limit(1);

            if (project?.woBasicDetailId) {
                const [woBasic] = await this.db
                    .select({ woDraft: woBasicDetails.woDraft })
                    .from(woBasicDetails)
                    .where(eq(woBasicDetails.id, project.woBasicDetailId))
                    .limit(1);

                const woDraftPaths = this.toAttachmentPaths(woBasic?.woDraft).filter((path) =>
                    this.resolveUploadAbsolutePath(path),
                );
                if (woDraftPaths.length > 0) {
                    return { paths: woDraftPaths, label: 'WO Document' };
                }
            }
        }

        // 3) EMD / tender flow: the main tender document.
        if (paymentReq.tenderId) {
            const [tender] = await this.db
                .select({ documents: tenderInfos.documents })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, paymentReq.tenderId))
                .limit(1);

            const mainDoc = this.parseTenderMainDoc(tender?.documents);
            if (mainDoc && this.resolveUploadAbsolutePath(mainDoc)) {
                return { paths: [mainDoc], label: 'Tender Document' };
            }
        }

        return { paths: [], label: '' };
    };

    /**
     * Builds the courier address block shown in the BG cover letter.
     * Prefers the structured JSON saved by the forms, falls back to the
     * free-text column (EMD flow).
     */
    private resolveBgCourierAddress = (
        instrument: { courierAddressJson?: unknown; courierAddress?: string | null } | null | undefined,
    ): string => {
        const json = instrument?.courierAddressJson as Record<string, any> | null | undefined;
        if (json && typeof json === 'object') {
            const parts = [
                [json.line1, json.line2].filter(Boolean).join(', '),
                json.city,
                [json.state, json.pincode].filter(Boolean).join(' - '),
            ].filter((part): part is string => typeof part === 'string' && part.trim().length > 0);

            if (parts.length > 0) {
                return parts.join('\n');
            }
        }

        return instrument?.courierAddress?.trim() || '';
    };

    private buildBgEnvelopeData = (
        instrument: { courierAddressJson?: unknown; courierAddress?: string | null } | null | undefined,
    ): { to_name: string; to_address_lines: string[]; contact_number: string } => {
        const json = (instrument?.courierAddressJson ?? null) as Record<string, any> | null;

        if (json && typeof json === 'object') {
            const addressLines = [
                json.line1,
                json.line2,
                json.city,
                [json.state, json.pincode].filter(Boolean).join(' - '),
            ].filter((part): part is string => typeof part === 'string' && part.trim().length > 0);

            return {
                to_name: json.name || '',
                to_address_lines: addressLines,
                contact_number: json.phone || '',
            };
        }

        const addressLines = (instrument?.courierAddress || '')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line.length > 0);

        return { to_name: '', to_address_lines: addressLines, contact_number: '' };
    };

    private resolveBgReference = async (
        paymentReq: { tenderNo?: string | null; projectId?: number | null; tenderId?: number | null },
    ): Promise<{ label: string; value: string; date: string | Date | null } | null> => {
        const storedReference = paymentReq.tenderNo?.trim();
        const hasStoredReference = !!storedReference && storedReference.toUpperCase() !== 'NA';

        if (paymentReq.tenderId && paymentReq.tenderId > 0) {
            const [tender] = await this.db
                .select({ tenderNo: tenderInfos.tenderNo, dueDate: tenderInfos.dueDate })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, paymentReq.tenderId))
                .limit(1);

            const tenderNo = tender?.tenderNo?.trim();
            const value = tenderNo && tenderNo.toUpperCase() !== 'NA'
                ? tenderNo
                : hasStoredReference
                    ? storedReference
                    : '';

            if (value) {
                return { label: 'Tender No.', value, date: tender?.dueDate ?? null };
            }
        }

        if (paymentReq.projectId) {
            try {
                const [project] = await this.db
                    .select({ woBasicDetailId: projects.woBasicDetailId })
                    .from(projects)
                    .where(eq(projects.id, paymentReq.projectId))
                    .limit(1);

                if (project?.woBasicDetailId) {
                    const [woBasic] = await this.db
                        .select({ woNumber: woBasicDetails.woNumber, woDate: woBasicDetails.woDate })
                        .from(woBasicDetails)
                        .where(eq(woBasicDetails.id, project.woBasicDetailId))
                        .limit(1);

                    const woNumber = woBasic?.woNumber?.trim();
                    const value = woNumber && woNumber.toUpperCase() !== 'NA'
                        ? woNumber
                        : hasStoredReference
                            ? storedReference
                            : '';

                    if (value) {
                        return { label: 'Work Order No.', value, date: woBasic?.woDate ?? null };
                    }
                }
            } catch (error) {
                this.logger.warn(
                    `Failed to resolve WO number for BG cover letter (project ${paymentReq.projectId}): ${error instanceof Error ? error.message : String(error)}`
                );
            }
        }

        if (hasStoredReference) {
            return { label: 'Tender No.', value: storedReference, date: null };
        }

        return null;
    };

    /**
     * Looks up the client C&P contact (name + designation) by the email saved
     * in `instrument_bg_details.bg_client_cp`, across the three contact tables.
     */
    private resolveBgCoveringLetterCp = async (
        email: string | null | undefined,
    ): Promise<{ name: string; designation: string }> => {
        const fallback = { name: '', designation: '' };
        const normalized = email?.trim().toLowerCase();
        if (!normalized) {
            return fallback;
        }

        try {
            const [wo] = await this.db
                .select({ name: woContacts.name, designation: woContacts.designation })
                .from(woContacts)
                .where(sql`lower(${woContacts.email}) = ${normalized}`)
                .limit(1);
            if (wo?.name) {
                return { name: wo.name, designation: wo.designation || '' };
            }

            const [tc] = await this.db
                .select({ name: tenderClients.clientName, designation: tenderClients.clientDesignation })
                .from(tenderClients)
                .where(sql`lower(${tenderClients.clientEmail}) = ${normalized}`)
                .limit(1);
            if (tc?.name) {
                return { name: tc.name, designation: tc.designation || '' };
            }

            const [oc] = await this.db
                .select({ name: otherContacts.name, designation: otherContacts.designation })
                .from(otherContacts)
                .where(sql`lower(${otherContacts.email}) = ${normalized}`)
                .limit(1);
            if (oc?.name) {
                return { name: oc.name, designation: oc.designation || '' };
            }
        } catch (error) {
            this.logger.warn(
                `Failed to resolve C&P contact for BG cover letter (email ${normalized}): ${error instanceof Error ? error.message : String(error)}`
            );
        }

        return fallback;
    };

    /**
     * Data for the prefilled BG application format (the AU Bank form).
     * Undefined values fall back to the built-in sample; empty strings stay empty
     * (used by real generation, where missing fields must render blank).
     */
    private buildBgPrefilledData = (
        overrides: Partial<Record<
            'date' | 'bgAmount' | 'beneficiaryName' | 'beneficiaryAddress' | 'bgExpiryDate' |
            'claimExpiryDate' | 'accountNo' | 'ifsc' | 'uniqueCode' | 'fdrNo',
            string
        >> = {},
    ): Record<string, any> => {
        const pick = (value: string | undefined, fallback: string): string =>
            value === undefined ? fallback : value;

        return {
            date: pick(overrides.date, this.formatDateDDMMYYYY(new Date())),
            bgAmount: pick(overrides.bgAmount, '75,636/-'),
            beneficiaryName: pick(overrides.beneficiaryName, 'NHPC Limited'),
            beneficiaryAddress: pick(
                overrides.beneficiaryAddress,
                'NHPC Office Complex, Sector-33, Faridabad (Haryana) -121003 (India).'
            ),
            bgExpiryDate: pick(overrides.bgExpiryDate, '31-01-2028'),
            claimExpiryDate: pick(overrides.claimExpiryDate, '30-04-2028'),
            accountNo: pick(overrides.accountNo, '2502245699295242'),
            ifsc: pick(overrides.ifsc, 'SBIN0003704'),
            uniqueCode: pick(overrides.uniqueCode, ''),
            fdrNo: pick(overrides.fdrNo, '______________'),
        };
    };

    /**
     * Formats a mobile number as +91-XXXXXXXXXX for the cover letter signature
     * blocks. Accepts numbers stored with or without the country code.
     */
    private formatPhoneWithCountryCode = (value: string | null | undefined): string => {
        const raw = (value || '').trim();
        if (!raw) return '';

        const digits = raw.replace(/\D/g, '');
        if (!digits) return raw;

        const local = digits.length > 10 ? digits.slice(-10) : digits;
        return `+91-${local}`;
    };

    private formatCurrency = (amount: number) => {
        return `₹${amount.toLocaleString('en-IN')}`;
    };

    private buildPublicFileUrl = (filePath: string): string => {
        const apiUrl = (this.configService.get<string>('app.apiUrl') || '').replace(/\/+$/, '');
        const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
        if (!apiUrl || !normalized) {
            return '';
        }

        const encoded = normalized
            .split('/')
            .filter((segment) => segment.length > 0)
            .map((segment) => encodeURIComponent(segment))
            .join('/');

        return `${apiUrl}/files/serve/${encoded}`;
    };

    private toAttachmentPaths = (value: string | string[] | null | undefined): string[] => {
        if (!value) {
            return [];
        }

        if (Array.isArray(value)) {
            return value.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
        }

        if (typeof value !== 'string' || value.trim().length === 0) {
            return [];
        }

        const trimmed = value.trim();

        // Dummy marker left behind when a file input was submitted without a file
        if (trimmed.includes('[object File]')) {
            return [];
        }

        if (trimmed.startsWith('[')) {
            try {
                const parsed = JSON.parse(trimmed);
                const list: string[] = Array.isArray(parsed) ? parsed : [parsed];
                return list.filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
            } catch {
                // Not valid JSON — fall through and treat it as a single path
            }
        }

        return [trimmed];
    };

    private resolveUploadAbsolutePath = (value: string): string | null => {
        const normalized = value
            .replace(/\\/g, '/')
            .replace(/^\/+/, '')
            .replace(/^uploads\//, '');

        if (!normalized) {
            return null;
        }

        const segments = normalized.split('/');
        if (segments.includes('..')) {
            return null;
        }

        const uploadsRoot = join(process.cwd(), 'uploads');

        if (normalized.startsWith('bi-dashboard/')) {
            const absolute = join(uploadsRoot, normalized);
            return existsSync(absolute) ? absolute : null;
        }

        const candidates: string[] = [];
        const context = segments[0];

        if (context in FILE_CONFIGS) {
            const config = FILE_CONFIGS[context];
            [config.storageDir, config.moduleStorageDir].forEach((dir) => {
                if (!dir) return;
                const absolute = join(uploadsRoot, dir, normalized);
                if (!candidates.includes(absolute)) {
                    candidates.push(absolute);
                }
            });
        } else {
            ['operations', 'tendering'].forEach((dir) => {
                candidates.push(join(uploadsRoot, dir, normalized));
            });
        }

        candidates.push(join(uploadsRoot, normalized));

        return candidates.find((candidate) => existsSync(candidate)) ?? null;
    };

    private stageMailAttachments = (
        modulePath: string,
        instrumentId: number,
        items: Array<{ path: string; name: string }>,
    ): Array<{ path: string; name: string }> => {
        const staged: Array<{ path: string; name: string }> = [];
        const seenSources = new Set<string>();
        const nameCounts = new Map<string, number>();
        const relativeDir = `${modulePath}/mail-attachments/${instrumentId}`;
        const targetDir = join(process.cwd(), 'uploads', relativeDir);

        items.forEach((item) => {
            const sourceRelative = item.path.replace(/\\/g, '/');
            if (seenSources.has(sourceRelative)) return;

            const sourceAbsolute = this.resolveUploadAbsolutePath(sourceRelative);
            if (!sourceAbsolute) return;

            seenSources.add(sourceRelative);

            const count = (nameCounts.get(item.name) ?? 0) + 1;
            nameCounts.set(item.name, count);
            const suffix = count > 1 ? ` (${count})` : '';
            const fileName = `${item.name}${suffix}${extname(sourceRelative)}`;

            mkdirSync(targetDir, { recursive: true });
            copyFileSync(sourceAbsolute, join(targetDir, fileName));

            staged.push({
                path: `${relativeDir}/${fileName}`,
                name: `${item.name}${suffix}`,
            });
        });

        return staged;
    };

    private stageBgMailAttachments = (
        instrumentId: number,
        items: Array<{ path: string; name: string }>,
    ): Array<{ path: string; name: string }> =>
        this.stageMailAttachments('bi-dashboard/bank-guarantee', instrumentId, items);

    private stageFdrMailAttachments = (
        instrumentId: number,
        items: Array<{ path: string; name: string }>,
    ): Array<{ path: string; name: string }> =>
        this.stageMailAttachments('bi-dashboard/fdr', instrumentId, items);

    private stageDdMailAttachments = (
        instrumentId: number,
        items: Array<{ path: string; name: string }>,
    ): Array<{ path: string; name: string }> =>
        this.stageMailAttachments('bi-dashboard/demand-draft', instrumentId, items);

    private normalizeMailIds = (value: unknown): string[] => {
        const list = Array.isArray(value)
            ? value
            : typeof value === 'string' && value.trim().length > 0
                ? (() => {
                    try {
                        const parsed = JSON.parse(value);
                        return Array.isArray(parsed) ? parsed : [parsed];
                    } catch {
                        return [value];
                    }
                })()
                : [];
        return list
            .filter((email): email is string => typeof email === 'string')
            .map((email) => email.trim())
            .filter((email) => email.length > 0);
    };

    private buildBgBankRequestAttachmentItems = async (
        paymentReq: { tenderId?: number | null; projectId?: number | null },
        bgDetails: Record<string, any> | null | undefined,
    ): Promise<{
        items: Array<{ path: string; name: string; key: string }>;
        supportingDocName: string;
    }> => {
        const supportingDoc = await this.resolveBgSupportingDocs(paymentReq, bgDetails);
        const supportingDocName = supportingDoc.label === 'WO Document'
            ? 'WO Document'
            : supportingDoc.label === 'Tender Document'
                ? 'Tender Document'
                : 'Request Letter from Beneficiary';

        const items = [
            ...this.toAttachmentPaths(bgDetails?.prefilledSignedBg).map((path) => ({
                path,
                name: 'Request Letter - Signed by CEO',
                key: 'prefilledSignedBg',
            })),
            ...supportingDoc.paths.map((path) => ({
                path,
                name: supportingDocName,
                key: 'supportingDoc',
            })),
            ...this.toAttachmentPaths(
                bgDetails?.bgFormatTe || bgDetails?.bgFormatTl || bgDetails?.bgSoftCopy,
            ).map((path) => ({
                path,
                name: 'BG Format',
                key: 'bgFormat',
            })),
            ...this.toAttachmentPaths(bgDetails?.fdrCopy).map((path) => ({
                path,
                name: 'FDR Copy',
                key: 'fdrCopy',
            })),
        ];

        return { items, supportingDocName };
    };

    private buildBgCreatedAttachmentItems = (
        bgDetails: Record<string, any> | null | undefined,
    ): Array<{ path: string; name: string; key: string }> => [
        ...this.toAttachmentPaths(bgDetails?.bgSignedCoveringLetter).map((path) => ({
            path,
            name: 'Signed Covering Letter',
            key: 'bgSignedCoveringLetter',
        })),
        ...this.toAttachmentPaths(bgDetails?.bgUpload).map((path) => ({
            path,
            name: 'Soft Copy of BG',
            key: 'bgUpload',
        })),
    ];

    private buildBgSubmittedAttachmentItems = (
        bgDetails: Record<string, any> | null | undefined,
        courierDocketSlip: string,
    ): Array<{ path: string; name: string; key: string }> => [
        ...this.toAttachmentPaths(bgDetails?.bgSignedCoveringLetter).map((path) => ({
            path,
            name: 'Covering Letter',
            key: 'bgSignedCoveringLetter',
        })),
        ...this.toAttachmentPaths(bgDetails?.bgUpload).map((path) => ({
            path,
            name: 'Soft Copy of the BG',
            key: 'bgUpload',
        })),
        ...this.toAttachmentPaths(courierDocketSlip).map((path) => ({
            path,
            name: 'Courier Docket Slip',
            key: 'docketSlip',
        })),
        ...this.toAttachmentPaths(bgDetails?.sfmsConf).map((path) => ({
            path,
            name: 'SFMS Confirmation',
            key: 'sfmsConf',
        })),
    ];

    private resolveBgSubmittedCourier = async (instrument: {
        reqNo?: string | null;
        docketNo?: string | null;
        docketSlip?: string | null;
    }): Promise<{ courierProvider: string; courierDocketNo: string; courierDocketSlip: string }> => {
        let courierProvider = '';
        let courierDocketNo = instrument.docketNo?.trim() || '';
        let courierDocketSlip = instrument.docketSlip?.trim() || '';

        const courierId = instrument.reqNo ? Number(instrument.reqNo) : NaN;
        if (!isNaN(courierId)) {
            const [courier] = await this.db
                .select({
                    courierProvider: couriers.courierProvider,
                    docketNo: couriers.docketNo,
                    docketSlip: couriers.docketSlip,
                })
                .from(couriers)
                .where(eq(couriers.id, courierId))
                .limit(1);

            if (courier) {
                courierProvider = courier.courierProvider?.trim() || '';
                courierDocketNo = courier.docketNo?.trim() || courierDocketNo;
                courierDocketSlip = courier.docketSlip?.trim() || courierDocketSlip;
            }
        }

        return { courierProvider, courierDocketNo, courierDocketSlip };
    };

    async getBgMailPreview(
        instrumentId: number,
        stage: number,
        files: Record<string, string[] | undefined> = {},
    ): Promise<{ stage: number; attachments: Array<{ label: string; path: string }>; missing: string[] }> {
        const [result] = await this.db
            .select({
                instrument: paymentInstruments,
                request: paymentRequests,
                bgDetails: instrumentBgDetails,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentInstruments.requestId, paymentRequests.id))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!result || !result.instrument) {
            throw new Error(`Instrument ${instrumentId} not found`);
        }

        const overrides: Record<string, string> = {};
        const overrideFields: Record<string, string> = {
            prefilledSignedBg: 'prefilledSignedBg',
            bgFormatImran: 'bgFormatTe',
            fdrCopy: 'fdrCopy',
            bgSignedCoveringLetter: 'bgSignedCoveringLetter',
            bgUpload: 'bgUpload',
            sfmsConf: 'sfmsConf',
        };

        Object.entries(overrideFields).forEach(([fileKey, dbKey]) => {
            const value = files[fileKey];
            if (Array.isArray(value)) {
                overrides[dbKey] = value.length > 0 ? JSON.stringify(value) : '';
            }
        });

        const bgDetails = {
            ...(result.bgDetails ?? {}),
            ...overrides,
        };

        const expected: Array<{ key: string; label: string }> =
            stage === 1
                ? [
                    { key: 'prefilledSignedBg', label: 'Request Letter - Signed by CEO' },
                    { key: 'supportingDoc', label: 'PO / WO Draft / Tender Document' },
                    { key: 'bgFormat', label: 'BG Format' },
                ]
                : stage === 2
                    ? [
                        { key: 'bgSignedCoveringLetter', label: 'Signed Covering Letter' },
                        { key: 'bgUpload', label: 'Soft Copy of BG' },
                    ]
                    : [
                        { key: 'bgSignedCoveringLetter', label: 'Covering Letter' },
                        { key: 'bgUpload', label: 'Soft Copy of the BG' },
                        { key: 'docketSlip', label: 'Courier Docket Slip' },
                        { key: 'sfmsConf', label: 'SFMS Confirmation' },
                    ];

        let items: Array<{ path: string; name: string; key: string }> = [];

        if (stage === 1) {
            const built = await this.buildBgBankRequestAttachmentItems(result.request, bgDetails);
            items = built.items;
        } else if (stage === 2) {
            items = this.buildBgCreatedAttachmentItems(bgDetails);
        } else {
            const courier = await this.resolveBgSubmittedCourier(result.instrument);
            items = this.buildBgSubmittedAttachmentItems(bgDetails, courier.courierDocketSlip);
        }

        const existing = items.filter((item) => this.resolveUploadAbsolutePath(item.path));
        const attachedKeys = new Set(existing.map((item) => item.key));

        return {
            stage,
            attachments: existing.map((item) => ({ label: item.name, path: item.path })),
            missing: expected
                .filter((item) => !attachedKeys.has(item.key))
                .map((item) => item.label),
        };
    }

    /**
     * Preview the documents attached to the FDR mail for a given stage.
     * Stage 1 = bank request mail (CEO-signed bank form + request letter).
     * Stage 2 = FDR created mail to the tendering team (soft copy of the FDR).
     */
    async getFdrMailPreview(
        instrumentId: number,
        stage: number,
        files: Record<string, string[] | undefined> = {},
    ): Promise<{ stage: number; attachments: Array<{ label: string; path: string }>; missing: string[] }> {
        const [result] = await this.db
            .select({
                instrument: paymentInstruments,
                fdrDetails: instrumentFdrDetails,
            })
            .from(paymentInstruments)
            .leftJoin(instrumentFdrDetails, eq(instrumentFdrDetails.instrumentId, paymentInstruments.id))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!result || !result.instrument) {
            throw new Error(`Instrument ${instrumentId} not found`);
        }

        const overrides: Record<string, string> = {};
        const overrideFields: Record<string, string> = {
            prefilledSignedFdr: 'prefilledSignedFdr',
            uploadDocuments: 'uploadDocuments',
            fdrCopy: 'fdrCopy',
        };

        Object.entries(overrideFields).forEach(([fileKey, dbKey]) => {
            const value = files[fileKey];
            if (Array.isArray(value)) {
                overrides[dbKey] = value.length > 0 ? JSON.stringify(value) : '';
            }
        });

        const fdrDetails = {
            ...(result.fdrDetails ?? {}),
            ...overrides,
        } as Record<string, any>;

        const expected: Array<{ key: string; label: string }> = stage === 2
            ? [{ key: 'fdrCopy', label: 'Soft Copy of FDR' }]
            : [
                { key: 'prefilledSignedFdr', label: 'Bank Form - Signed by CEO' },
                { key: 'uploadDocuments', label: 'Request Letter - Signed by CEO' },
            ];

        let items: Array<{ path: string; name: string; key: string }> = [];

        if (stage === 2) {
            items = this.toAttachmentPaths(fdrDetails.fdrCopy).map((path) => ({
                path,
                name: 'Soft Copy of FDR',
                key: 'fdrCopy',
            }));
        } else {
            items = [
                ...this.toAttachmentPaths(fdrDetails.prefilledSignedFdr).map((path) => ({
                    path,
                    name: 'Bank Form - Signed by CEO',
                    key: 'prefilledSignedFdr',
                })),
                ...this.toAttachmentPaths(fdrDetails.uploadDocuments).map((path) => ({
                    path,
                    name: 'Request Letter - Signed by CEO',
                    key: 'uploadDocuments',
                })),
            ];
        }

        const existing = items.filter((item) => this.resolveUploadAbsolutePath(item.path));
        const attachedKeys = new Set(existing.map((item) => item.key));

        return {
            stage,
            attachments: existing.map((item) => ({ label: item.name, path: item.path })),
            missing: expected
                .filter((item) => !attachedKeys.has(item.key))
                .map((item) => item.label),
        };
    }

    async sendDdMailAfterChequeAction(
        chequeInstrument: any,
        chequeDetails: any,
        ddInstrumentId: number,
        tenderId: number,
        requestId: number,
    ) {
        const frontendDdLink = `${this.getFrontendUrl()}/bi-dashboard/demand-draft/action/${ddInstrumentId}`;

        const [ddInstrument] = await this.db
            .select({
                purpose: paymentInstruments.purpose,
                courierDeadline: paymentInstruments.courierDeadline,
                favouring: paymentInstruments.favouring,
                payableAt: paymentInstruments.payableAt,
                amount: paymentInstruments.amount,
            })
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, ddInstrumentId))
            .limit(1);

        const [ddPaymentReq] = await this.db
            .select({ requestedBy: paymentRequests.requestedBy, team: paymentRequests.team, projectId: paymentRequests.projectId })
            .from(paymentRequests)
            .where(eq(paymentRequests.id, requestId))
            .limit(1);

        const tenderTeamId = await this.getTenderTeamId(tenderId, ddPaymentReq?.requestedBy || 0);

        const [kainaatUser] = await this.db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, 'kainaat@volksenergie.in'))
            .limit(1);

        const chequeFiles = String(chequeDetails.chequeImagePath || '')
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean)
            .map((p) => `cheque-images/${p.replace(/^cheque-images\//, '')}`);

        const handoverFile = chequeDetails.handover
            ? [String(chequeDetails.handover)]
            : [];

        const attachmentItems: Array<{ path: string; name: string }> = [
            ...chequeFiles.map((path) => ({ path, name: 'Soft copy of cheque' })),
            ...handoverFile.map((path) => ({ path, name: 'Receiving of cheque handed over' })),
        ];
        if (attachmentItems.length === 0 && chequeInstrument.generatedPdf) {
            attachmentItems.push({
                path: String(chequeInstrument.generatedPdf),
                name: 'Receiving of cheque handed over',
            });
        }

        const stagedAttachments = this.stageDdMailAttachments(ddInstrumentId, attachmentItems);
        const attachmentFiles = stagedAttachments.map((item) => item.path);

        const deadlineHours = ddInstrument?.courierDeadline && [24, 36, 48].includes(ddInstrument.courierDeadline)
            ? ddInstrument.courierDeadline
            : 24;

        try {
            const result = await this.emailService.sendPaymentEmail({
                requestId,
                tenderId: tenderId > 0 ? tenderId : undefined,
                eventType: 'DD_REQUEST',
                fromUserId: kainaatUser?.id ?? 8,
                subject: 'Cheque created - DD',
                template: 'dd-cheque-accepted',
                data: {
                    chequeNo: chequeDetails.chequeNo || 'N/A',
                    dueDate: this.formatDateDDMMYYYY(chequeDetails.dueDate),
                    amountFormatted: this.formatCurrency(Number(chequeInstrument.amount) || 0),
                    beneficiaryName: chequeInstrument.favouring || 'Not specified',
                    payableAt: chequeInstrument.payableAt || 'Not specified',
                    timeLimit: deadlineHours,
                    runnerName: 'Shyam Chand',
                    link: frontendDdLink,
                },
                attachments: attachmentFiles.length > 0 ? { files: attachmentFiles } : undefined,
                to: [{ type: 'emails', emails: ['sunilsain459@gmail.com'] }],
                cc: [
                    { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                    { type: 'emails', emails: ['goyal@volksenergie.in'] },
                    { type: 'emails', emails: ['accounts@volksenergie.in'] },
                    { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                ],
            });

            if (result.success) {
                this.logger.log(`DD cheque-accepted email sent for instrument ${ddInstrumentId}`);
            } else {
                this.logger.warn(`DD cheque-accepted email failed for instrument ${ddInstrumentId}: ${result.error}`);
            }
            return result;
        } catch (error) {
            this.logger.error(`Failed to send DD email for instrument ${requestId}`, error);
            return { success: false, message: 'Email failed' };
        }
    }

    async sendFdrMailAfterChequeAction(
        chequeInstrument: any,
        chequeDetails: any,
        fdrInstrumentId: number,
        tenderId: number,
        requestId: number,
    ) {
        const [tender] = await this.db
            .select()
            .from(tenderInfos)
            .where(eq(tenderInfos.id, tenderId))
            .limit(1);

        if (!tender) {
            this.logger.warn(`Tender ${tenderId} not found for FDR email, sending without label`);
        }
        
        const toEmails = await this.getResponsibleUserEmailByMode('FDR');

        const apiUrl = this.configService.get<string>('app.apiUrl') || '';

        const softCopyChequeUrl = chequeDetails.chequeImagePath
            ? `${apiUrl.replace('/api/v1', '')}/uploads/bi-dashboard/${chequeDetails.chequeImagePath}`
            : '';

        let receivingChequeUrl = '';
        if (chequeInstrument.generatedPdf) {
            receivingChequeUrl = `${apiUrl}/payment-requests/instruments/${chequeInstrument.id}/pdf`;
        } else {
            try {
                const chequeDate = this.formatDateDDMMYYYY(chequeInstrument.issueDate) || this.formatDateDDMMYYYY(new Date().toISOString());
                const pdfPaths = await this.pdfGenerator.generatePdfs(
                    'chqCret',
                    {
                        cheque_date: chequeDate,
                        cheque_amt: chequeInstrument.amount,
                        cheque_favour: chequeInstrument.favouring || 'Not specified',
                    },
                    chequeInstrument.id,
                    'FDR'
                );
                if (pdfPaths.length > 0) {
                    await this.db
                        .update(paymentInstruments)
                        .set({ generatedPdf: pdfPaths[0] })
                        .where(eq(paymentInstruments.id, chequeInstrument.id));
                    receivingChequeUrl = `${apiUrl}/payment-requests/instruments/${chequeInstrument.id}/pdf`;
                }
            } catch (error) {
                this.logger.error(`Failed to generate receiving PDF for cheque ${chequeInstrument.id}:`, error);
            }
        }

        const [fdrPaymentReq] = await this.db
            .select({ requestedBy: paymentRequests.requestedBy })
            .from(paymentRequests)
            .where(eq(paymentRequests.id, requestId))
            .limit(1);

        const tenderTeamId = await this.getTenderTeamId(tenderId, fdrPaymentReq?.requestedBy || 0);

        try {
            // From: Cheque responsible user — To: FDR responsible user
            const fdrFromUserId = await this.getResponsibleUserIdByMode('CHEQUE') ?? 33;
            const fdrCc: RecipientSource[] = [
                { type: 'role', role: 'Admin', teamId: tenderTeamId },
                { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                { type: 'emails', emails: ['accounts@volksenergie.in'] },
            ];
            const result = await this.emailService.sendPaymentEmail({
                requestId,
                tenderId: tenderId > 0 ? tenderId : undefined,
                eventType: 'FDR_REQUEST',
                fromUserId: fdrFromUserId,
                subject: `Cheque created for FDR`,
                template: 'fixed-deposit-receipt-request',
                data: {
                    chequeNo: chequeDetails.chequeNo || 'N/A',
                    dueDate: this.formatDateDDMMYYYY(chequeDetails.dueDate),
                    amountFormatted: this.formatCurrency(Number(chequeInstrument.amount) || 0),
                    softCopyCheque: softCopyChequeUrl,
                    receivingCheque: receivingChequeUrl,
                    timeLimit: chequeInstrument.courierDeadline || 24,
                    beneficiaryName: chequeInstrument.favouring || 'Not specified',
                    payableAt: chequeInstrument.payableAt || 'Not specified',
                    link: `${this.getFrontendUrl()}/bi-dashboard/fdrs/${fdrInstrumentId}`,
                    courierAddress: chequeInstrument.courierAddress || 'Not specified',
                },
                to: [{ type: 'emails', emails: [toEmails] }],
                cc: fdrCc,
            });

            if (result.success) {
                this.logger.log(`FDR email sent successfully for instrument ${requestId}`);
            } else {
                this.logger.warn(`FDR email failed for instrument ${requestId}: ${result.error}`);
            }
            return result;
        } catch (error) {
            this.logger.error(`Failed to send FDR email for instrument ${requestId}`, error);
            return { success: false, message: 'Email failed' };
        }
    }

    async sendDdCreatedMail(instrumentId: number, body: any, user: any) {
        const isAccepted = body.dd_req === 'Accepted';

        const [instrument] = await this.db
            .select({
                requestId: paymentInstruments.requestId,
                favouring: paymentInstruments.favouring,
                payableAt: paymentInstruments.payableAt,
                amount: paymentInstruments.amount,
                reqNo: paymentInstruments.reqNo,
            })
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found for DD created email`);
            return;
        }

        const [paymentReq] = await this.db
            .select({
                requestedBy: paymentRequests.requestedBy,
                tenderId: paymentRequests.tenderId,
                purpose: paymentRequests.purpose,
                tenderNo: paymentRequests.tenderNo,
                projectName: paymentRequests.projectName,
                projectId: paymentRequests.projectId,
            })
            .from(paymentRequests)
            .where(eq(paymentRequests.id, instrument.requestId))
            .limit(1);

        if (!paymentReq?.requestedBy) {
            this.logger.warn(`RequestedBy not found for DD instrument ${instrumentId}`);
            return;
        }

        const [ddDetails] = await this.db
            .select({
                ddNo: instrumentDdDetails.ddNo,
                ddDate: instrumentDdDetails.ddDate,
                ddRemarks: instrumentDdDetails.ddRemarks,
                ddCopyPath: instrumentDdDetails.ddCopyPath,
            })
            .from(instrumentDdDetails)
            .where(eq(instrumentDdDetails.instrumentId, instrumentId))
            .limit(1);

        let tenderName: string | null = null;
        let tenderTeamMember: number | null = null;
        if (paymentReq.tenderId > 0) {
            const [tender] = await this.db
                .select({ tenderName: tenderInfos.tenderName, teamMember: tenderInfos.teamMember })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, paymentReq.tenderId))
                .limit(1);
            tenderName = tender?.tenderName ?? null;
            tenderTeamMember = tender?.teamMember ?? null;
        }

        const tenderExecutiveId = tenderTeamMember ?? paymentReq.requestedBy;
        const [tenderExecutive] = await this.db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.id, tenderExecutiveId))
            .limit(1);

        const recipientEmail = tenderExecutive?.email;
        if (!recipientEmail) {
            this.logger.warn(`Tender executive email not found for DD instrument ${instrumentId}`);
            return;
        }

        const [sunilUser] = await this.db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, 'sunilsain459@gmail.com'))
            .limit(1);

        const tenderTeamId = await this.getTenderTeamId(paymentReq.tenderId || 0, paymentReq.requestedBy || 0);

        const [tlUserForTeam] = await this.db
            .select({ name: users.name })
            .from(users)
            .where(and(eq(users.team, tenderTeamId), eq(users.roleId, 3)))
            .limit(1);

        const coordinatorEmail = await this.recipientResolver.getTeamCoordinator(tenderTeamId);
        const ceoEmail = 'goyal@volksenergie.in';

        const courierRequestNo = isAccepted ? (body.req_no || instrument.reqNo || '') : '';
        const courierRequestLink = courierRequestNo
            ? `${this.getFrontendUrl()}/shared/couriers/show/${courierRequestNo}`
            : '';

        const ddCopyFiles = String(ddDetails?.ddCopyPath || '')
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean);

        const subjectName = tenderName || paymentReq.projectName || paymentReq.tenderNo || '';

        try {
            const result = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: paymentReq.tenderId || undefined,
                eventType: isAccepted ? 'DD_CREATED' : 'DD_REJECTED',
                fromUserId: sunilUser?.id ?? 42,
                subject: isAccepted
                    ? `Request for DD - ${paymentReq.purpose || 'DD'} - ${subjectName}`.trim()
                    : `Request for DD Rejected - ${paymentReq.purpose || 'DD'}`,
                template: isAccepted ? 'dd-created' : 'dd-rejected',
                data: {
                    teName: tenderExecutive?.name || 'Tender Executive',
                    coordinatorEmail: coordinatorEmail || 'Coordinator',
                    ceoEmail,
                    tlName: tlUserForTeam?.name || 'Team Leader',
                    isAccepted,
                    issueDate: isAccepted ? (this.formatDateDDMMYYYY(ddDetails?.ddDate ?? body.dd_date) || '') : '',
                    chequeNo: isAccepted ? (ddDetails?.ddNo || body.dd_no || '') : '',
                    beneficiaryName: instrument.favouring || '—',
                    payableAt: instrument.payableAt || '—',
                    amountFormatted: instrument.amount ? this.formatCurrency(Number(instrument.amount)) : '—',
                    courierRequestNo: courierRequestNo || '—',
                    courierRequestLink,
                    remarks: isAccepted ? (ddDetails?.ddRemarks || body.remarks || '') : (body.reason_req || ''),
                },
                attachments: isAccepted && ddCopyFiles.length > 0
                    ? { files: ddCopyFiles }
                    : undefined,
                to: [{ type: 'emails', emails: [recipientEmail] }],
                cc: [
                    { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                    { type: 'emails', emails: [ceoEmail] },
                    { type: 'emails', emails: ['accounts@volksenergie.in'] },
                    { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                ],
            });

            if (result.success) {
                this.logger.log(`DD created email sent for instrument ${instrumentId}`);
            } else {
                this.logger.warn(`DD created email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send DD created email for instrument ${instrumentId}:`, error);
        }
    }

    /**
     * Sends the FDR rejection mail to the tender executive. Acceptance no
     * longer mails the tender executive (only the bank request goes out), so
     * this method is rejection-only.
     */
    async sendFdrCreatedMail(instrumentId: number, body: any, user: any) {
        const [instrument] = await this.db
            .select({
                requestId: paymentInstruments.requestId,
                rejectionReason: paymentInstruments.rejectionReason,
            })
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found for FDR rejected email`);
            return;
        }

        const [paymentReq] = await this.db
            .select({
                requestedBy: paymentRequests.requestedBy,
                tenderId: paymentRequests.tenderId,
                purpose: paymentRequests.purpose,
                tenderNo: paymentRequests.tenderNo,
                projectId: paymentRequests.projectId,
                projectName: paymentRequests.projectName,
                team: paymentRequests.team,
            })
            .from(paymentRequests)
            .where(eq(paymentRequests.id, instrument.requestId))
            .limit(1);

        if (!paymentReq?.requestedBy) {
            this.logger.warn(`RequestedBy not found for FDR instrument ${instrumentId}`);
            return;
        }

        const [reqUser] = await this.db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.id, paymentReq.requestedBy))
            .limit(1);

        if (!reqUser?.email) {
            this.logger.warn(`Requester email not found for FDR instrument ${instrumentId}`);
            return;
        }

        const tenderTeamId = await this.resolveRequestTeamId(paymentReq);

        // Purpose + Tender/WO name for the rejection mail.
        const [fdrDetails] = await this.db
            .select({ fdrPurpose: instrumentFdrDetails.fdrPurpose })
            .from(instrumentFdrDetails)
            .where(eq(instrumentFdrDetails.instrumentId, instrumentId))
            .limit(1);

        let tenderName: string | null = null;
        if (paymentReq.tenderId && paymentReq.tenderId > 0) {
            const [tender] = await this.db
                .select({ tenderName: tenderInfos.tenderName })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, paymentReq.tenderId))
                .limit(1);
            tenderName = tender?.tenderName ?? null;
        }

        const rawPurpose = (fdrDetails?.fdrPurpose || paymentReq.purpose || '').trim();
        const purposeLabel = formatFdrPurpose(rawPurpose, paymentReq.purpose || '');
        const isBgPurpose = rawPurpose.toUpperCase() === 'BANK_GUARANTEE';
        const rawName = (tenderName || paymentReq.projectName || '').trim();
        const hasName = !!rawName && rawName.toUpperCase() !== 'NA';
        const subjectName = isBgPurpose || !hasName ? 'NA' : rawName;

        const rejectionReason = (body.reason_req || instrument.rejectionReason || '').toString().trim();

        try {
            // From: FDR responsible user — To: Requestor
            const fdrFromUserId = await this.getResponsibleUserIdByMode('FDR') ?? 33;
            const fdrCc: RecipientSource[] = [
                { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                { type: 'emails', emails: ['goyal@volksenergie.in'] },
                { type: 'emails', emails: ['accounts@volksenergie.in'] },
                { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
            ];
            const result = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: paymentReq.tenderId || undefined,
                eventType: 'FDR_REJECTED',
                fromUserId: fdrFromUserId,
                subject: `FDR Request Rejected - ${purposeLabel} - ${subjectName}`,
                template: 'fdr-rejected',
                data: {
                    tenderExecutive: reqUser.name,
                    rejectionReason,
                },
                to: [{ type: 'emails', emails: [reqUser.email] }],
                cc: fdrCc,
            });

            if (result.success) {
                this.logger.log(`FDR rejected email sent for instrument ${instrumentId}`);
            } else {
                this.logger.warn(`FDR rejected email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send FDR rejected email for instrument ${instrumentId}:`, error);
        }
    }

    /**
     * Sends the request to the bank once Stage 1 (Accounts Form) is accepted.
     * Carries the CEO-signed bank form and request letter uploaded in Stage 1.
     * Not sent for FDRs raised against a Bank Guarantee.
     */
    async sendFdrBankRequestEmail(instrumentId: number): Promise<void> {
        try {
            const [result] = await this.db
                .select({
                    instrument: paymentInstruments,
                    request: paymentRequests,
                    fdrDetails: instrumentFdrDetails,
                })
                .from(paymentInstruments)
                .innerJoin(paymentRequests, eq(paymentInstruments.requestId, paymentRequests.id))
                .leftJoin(instrumentFdrDetails, eq(instrumentFdrDetails.instrumentId, paymentInstruments.id))
                .where(eq(paymentInstruments.id, instrumentId))
                .limit(1);

            if (!result || !result.instrument) {
                this.logger.warn(`FDR bank request email skipped: instrument ${instrumentId} not found`);
                return;
            }

            const { instrument, request, fdrDetails } = result;

            const rawPurpose = (fdrDetails?.fdrPurpose || request.purpose || '').trim();
            if (rawPurpose.toUpperCase() === 'BANK_GUARANTEE') {
                this.logger.log(
                    `FDR bank request email skipped for instrument ${instrumentId}: purpose is Bank Guarantee`,
                );
                return;
            }

            const bankMailIds = this.normalizeMailIds(fdrDetails?.bankMailIds);
            if (bankMailIds.length === 0) {
                this.logger.warn(
                    `FDR bank request email skipped: no bank mail ids saved for instrument ${instrumentId}`,
                );
                return;
            }

            const bankMailIdsCc = this.normalizeMailIds(fdrDetails?.bankMailIdsCc);
            const tenderTeamId = await this.resolveRequestTeamId(request);

            const ccSources: RecipientSource[] = [
                { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                { type: 'emails', emails: ['accounts@volksenergie.in'] },
                { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
            ];

            if (bankMailIdsCc.length > 0) {
                ccSources.push({ type: 'emails', emails: bankMailIdsCc });
            }

            let tenderName: string | null = null;
            if (request.tenderId && request.tenderId > 0) {
                const [tender] = await this.db
                    .select({ tenderName: tenderInfos.tenderName })
                    .from(tenderInfos)
                    .where(eq(tenderInfos.id, request.tenderId))
                    .limit(1);
                tenderName = tender?.tenderName ?? null;
            }

            const rawName = (tenderName || request.projectName || '').trim();
            const hasName = !!rawName && rawName.toUpperCase() !== 'NA';
            const purposeLabel = formatFdrPurpose(rawPurpose, request.purpose || 'Other Payment');
            const subject = hasName
                ? `Request for FDR - ${purposeLabel} - ${rawName}`
                : `Request for FDR - ${purposeLabel}`;

            const attachmentItems = [
                ...this.toAttachmentPaths(fdrDetails?.prefilledSignedFdr).map((path) => ({
                    path,
                    name: 'Bank Form - Signed by CEO',
                })),
                ...this.toAttachmentPaths(fdrDetails?.uploadDocuments).map((path) => ({
                    path,
                    name: 'Request Letter - Signed by CEO',
                })),
            ];

            const stagedAttachments = this.stageFdrMailAttachments(instrumentId, attachmentItems);
            const attachmentFiles = stagedAttachments.map((attachment) => attachment.path);

            const [ceoUser] = await this.db
                .select({ id: users.id })
                .from(users)
                .where(eq(users.email, 'goyal@volksenergie.in'))
                .limit(1);

            let fromUserId = ceoUser?.id;
            if (!fromUserId) {
                this.logger.warn('CEO user not found for FDR bank request email, falling back to Imran');
                const [imranUser] = await this.db
                    .select({ id: users.id })
                    .from(users)
                    .where(eq(users.email, 'imran@volksenergie.in'))
                    .limit(1);
                fromUserId = imranUser?.id ?? 33;
            }

            await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: request.tenderId || undefined,
                eventType: 'FDR_BANK_REQUEST',
                template: 'fdr-bank-request',
                subject,
                fromUserId,
                to: [{ type: 'emails', emails: bankMailIds }],
                cc: ccSources,
                data: {
                    purpose: purposeLabel,
                    beneficiaryName: instrument.favouring || '',
                    fdrExpiryDate: this.formatDateDDMMYYYY(fdrDetails?.fdrExpiryDate) || 'NA',
                    amount: (Number(instrument.amount) || 0).toLocaleString('en-IN'),
                    debitAccountNo: '2502245699295242',
                },
                attachments: { files: attachmentFiles },
            });

            this.logger.log(
                `FDR bank request email sent for instrument ${instrumentId} to ${bankMailIds.join(', ')}`,
            );
        } catch (error) {
            this.logger.error(`Failed to send FDR bank request email for instrument ${instrumentId}:`, error);
            throw error;
        }
    }

    /**
     * Notifies the tendering team (first Stage 2 save) that the FDR has been
     * created, with the soft copy uploaded in Stage 2 attached.
     * Not sent for FDRs raised against a Bank Guarantee.
     */
    async sendFdrCreatedTeamEmail(instrumentId: number, body: any = {}): Promise<void> {
        try {
            const [result] = await this.db
                .select({
                    instrument: paymentInstruments,
                    request: paymentRequests,
                    fdrDetails: instrumentFdrDetails,
                })
                .from(paymentInstruments)
                .innerJoin(paymentRequests, eq(paymentInstruments.requestId, paymentRequests.id))
                .leftJoin(instrumentFdrDetails, eq(instrumentFdrDetails.instrumentId, paymentInstruments.id))
                .where(eq(paymentInstruments.id, instrumentId))
                .limit(1);

            if (!result || !result.instrument) {
                this.logger.warn(`FDR created (team) email skipped: instrument ${instrumentId} not found`);
                return;
            }

            const { instrument, request, fdrDetails } = result;

            const rawPurpose = (fdrDetails?.fdrPurpose || request.purpose || '').trim();
            if (rawPurpose.toUpperCase() === 'BANK_GUARANTEE') {
                this.logger.log(
                    `FDR created (team) email skipped for instrument ${instrumentId}: purpose is Bank Guarantee`,
                );
                return;
            }

            const [reqUser] = request.requestedBy
                ? await this.db
                    .select({ name: users.name, email: users.email })
                    .from(users)
                    .where(eq(users.id, request.requestedBy))
                    .limit(1)
                : [];

            if (!reqUser?.email) {
                this.logger.warn(
                    `FDR created (team) email skipped: requester email not found for instrument ${instrumentId}`,
                );
                return;
            }

            let tenderName: string | null = null;
            if (request.tenderId && request.tenderId > 0) {
                const [tender] = await this.db
                    .select({ tenderName: tenderInfos.tenderName })
                    .from(tenderInfos)
                    .where(eq(tenderInfos.id, request.tenderId))
                    .limit(1);
                tenderName = tender?.tenderName ?? null;
            }

            const rawName = (tenderName || request.projectName || '').trim();
            const hasName = !!rawName && rawName.toUpperCase() !== 'NA';
            const purposeLabel = formatFdrPurpose(rawPurpose, request.purpose || 'Other Payment');
            const subject = hasName
                ? `FDR Created - ${purposeLabel} - ${rawName}`
                : `FDR Created - ${purposeLabel}`;

            const attachmentItems = this.toAttachmentPaths(fdrDetails?.fdrCopy).map((path) => ({
                path,
                name: 'Soft Copy of FDR',
            }));
            const stagedAttachments = this.stageFdrMailAttachments(instrumentId, attachmentItems);

            const [kailashUser] = await this.db
                .select({ id: users.id })
                .from(users)
                .where(eq(users.email, 'kailash@volksenergie.in'))
                .limit(1);

            const fromUserId =
                kailashUser?.id ?? (await this.getResponsibleUserIdByMode('FDR')) ?? 33;

            const tenderTeamId = await this.resolveRequestTeamId(request);
            const remarks = (body.remarks || '').toString().trim();

            const fdrCc: RecipientSource[] = [
                { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                { type: 'emails', emails: ['goyal@volksenergie.in'] },
                { type: 'emails', emails: ['accounts@volksenergie.in'] },
                { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
            ];

            await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: request.tenderId || undefined,
                eventType: 'FDR_STAGE2_SAVED',
                template: 'fdr-created-team',
                subject,
                fromUserId,
                to: [{ type: 'emails', emails: [reqUser.email] }],
                cc: fdrCc,
                data: {
                    tenderExecutiveName: reqUser.name || 'Tender Executive',
                    fdrDate: this.formatDateDDMMYYYY(body.fdr_date || fdrDetails?.fdrDate) || 'NA',
                    fdrNo: body.fdr_no || fdrDetails?.fdrNo || '',
                    beneficiaryName: instrument.favouring || '',
                    amount: (Number(instrument.amount) || 0).toLocaleString('en-IN'),
                    courierRequestNo: instrument.reqNo || '',
                    remarks,
                },
                attachments: { files: stagedAttachments.map((attachment) => attachment.path) },
            });

            this.logger.log(
                `FDR created (team) email sent for instrument ${instrumentId} to ${reqUser.email}`,
            );
        } catch (error) {
            this.logger.error(`Failed to send FDR created (team) email for instrument ${instrumentId}:`, error);
            throw error;
        }
    }

    async sendChequeCreatedMail(
        instrumentId: number,
        status: 'Accepted' | 'Rejected',
        rejectionReason?: string,
        userId?: number,
    ) {
        const [instrument] = await this.db
            .select({
                requestId: paymentInstruments.requestId,
                tenderId: paymentRequests.tenderId,
                requestedBy: paymentRequests.requestedBy,
                generatedPdf: paymentInstruments.generatedPdf,
                purpose: paymentInstruments.purpose,
            })
            .from(paymentInstruments)
            .leftJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found for cheque created email`);
            return;
        }

        let requestedUserName = 'Tender Executive';
        let recipientEmail = '';

        if (!instrument.requestedBy) {
            this.logger.warn(`RequestedBy not found for instrument ${instrumentId}, using fallback recipient`);
        } else {
            const [requestedUser] = await this.db
                .select({ name: users.name, email: users.email })
                .from(users)
                .where(eq(users.id, instrument.requestedBy))
                .limit(1);

            if (requestedUser) {
                requestedUserName = requestedUser.name || requestedUserName;
                recipientEmail = requestedUser.email || '';
            }
            if (!recipientEmail) {
                this.logger.warn(`Requested user email not found for instrument ${instrumentId}, using fallback`);
            }
        }

        const [chequeDetails] = await this.db
            .select()
            .from(instrumentChequeDetails)
            .where(eq(instrumentChequeDetails.instrumentId, instrumentId))
            .limit(1);

        const apiUrl = this.configService.get<string>('app.apiUrl') || '';
        const baseUrl = apiUrl.replace('/api/v1', '');

        const chequePdfUrl = chequeDetails?.chequeImagePath
            ? `${baseUrl}/uploads/bi-dashboard/${chequeDetails.chequeImagePath}`
            : '';

        const receivingPdfUrl = instrument.generatedPdf
            ? `${apiUrl}/payment-requests/instruments/${instrumentId}/pdf`
            : '';

        const deliveryMethod = chequeDetails?.deliveryMethod || '';
        const tenderTeamId = await this.getTenderTeamId(instrument.tenderId || 0, instrument.requestedBy || 0);

        try {
            // From: Cheque responsible user — To: Requestor
            const result = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: instrument.tenderId || undefined,
                eventType: 'CHEQUE_CREATED',
                fromUserId: await this.getResponsibleUserIdByMode('CHEQUE') ?? 33,
                subject: `Cheque created - ${instrument.purpose}`,
                template: 'cheque-created',
                data: {
                    requestedBy: requestedUserName,
                    status: status === 'Accepted' ? 'Accepted' : 'Rejected',
                    chequePdfUrl,
                    remarks: status === 'Accepted' ? 'Your cheque has been created.' : '',
                    reason: rejectionReason || '',
                    chequeDeliveryMethod: deliveryMethod,
                    receivingPdfUrl,
                },
                to: [{ type: 'emails' as const, emails: [recipientEmail || 'gyan@volksenergie.in'] }],
                cc: [
                    { type: 'role', role: 'Admin', teamId: tenderTeamId },
                    { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                    { type: 'emails', emails: ['accounts@volksenergie.in'] },
                ],
            });

            if (result.success) {
                this.logger.log(`Cheque created email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
            } else {
                this.logger.warn(`Cheque created email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send cheque created email for instrument ${instrumentId}:`, error);
        }
    }

    /**
     * Generate PDFs for an instrument
     */
    async generatePdfsForInstrument(instrumentId: number) {
        const [instrument] = await this.db
            .select()
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            throw new Error(`Instrument ${instrumentId} not found`);
        }

        const instrumentTypeMap: Record<string, string> = {
            'DD': 'DD',
            'FDR': 'FDR',
            'BG': 'BG',
            'Cheque': 'CHEQUE',
            'Bank Transfer': 'BANK_TRANSFER',
            'Portal Payment': 'PORTAL',
        };

        const instrumentType = instrumentTypeMap[instrument.instrumentType] || instrument.instrumentType;

        try {
            const pdfPaths = await this.pdfGenerator.generatePdfs(
                `${instrumentType.toLowerCase()}-request`,
                {
                    amount: instrument.amount,
                    favouring: instrument.favouring,
                    payableAt: instrument.payableAt,
                },
                instrumentId,
                instrumentType
            );
            this.logger.log(`Generated PDFs for instrument ${instrumentId}: ${pdfPaths.join(', ')}`);
            return { success: true, instrumentId, pdfPaths };
        } catch (error) {
            this.logger.error(`Failed to generate PDF for instrument ${instrumentId}`, error);
            throw error;
        }
    }

    async generateBgPrefilledApplication(
        instrumentId: number,
        fdrNo?: string,
    ): Promise<{ pdfPath: string }> {
        const [result] = await this.db
            .select({
                instrument: paymentInstruments,
                bgDetails: instrumentBgDetails,
            })
            .from(paymentInstruments)
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!result?.instrument) {
            throw new Error(`Instrument ${instrumentId} not found`);
        }

        const { instrument, bgDetails } = result;
        const resolvedFdrNo = String(fdrNo ?? bgDetails?.fdrNo ?? '').trim();

        const prefilledBgData = this.buildBgPrefilledData({
            date: this.formatDateDDMMYYYY(new Date()),
            bgAmount: instrument.amount ? `${Number(instrument.amount).toLocaleString('en-IN')}/-` : '',
            beneficiaryName: bgDetails?.beneficiaryName || '',
            beneficiaryAddress: bgDetails?.beneficiaryAddress || '',
            bgExpiryDate: bgDetails?.bgExpiryDate ? this.formatDateDDMMYYYY(bgDetails.bgExpiryDate) : '',
            claimExpiryDate: bgDetails?.bgClaim ? this.formatDateDDMMYYYY(bgDetails.bgClaim) : '',
            accountNo: '2502245699295242',
            ifsc: bgDetails?.bgBankIfsc || '',
            uniqueCode: bgDetails?.uniqueCode || '',
            fdrNo: resolvedFdrNo,
        });

        const [pdfPath] = await this.pdfGenerator.generatePdfs(
            'bgPrefilledFormat',
            { ...prefilledBgData },
            instrumentId,
            'BG'
        );

        if (!pdfPath) {
            throw new Error(`Failed to generate BG prefilled format for instrument ${instrumentId}`);
        }

        await this.db
            .update(instrumentBgDetails)
            .set({ prefilledAppDocx: pdfPath })
            .where(eq(instrumentBgDetails.instrumentId, instrumentId));

        this.logger.log(`BG prefilled application generated for instrument ${instrumentId}: ${pdfPath}`);
        return { pdfPath };
    }

    async generateBgCoveringLetter(
        instrumentId: number,
        overrides: { bgNo?: string; bgDate?: string } = {},
    ): Promise<{ pdfPath: string; envelopePdfPath?: string }> {
        const [result] = await this.db
            .select({
                instrument: paymentInstruments,
                request: paymentRequests,
                bgDetails: instrumentBgDetails,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentInstruments.requestId, paymentRequests.id))
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!result?.instrument) {
            throw new Error(`Instrument ${instrumentId} not found`);
        }

        const { instrument, request: paymentReq, bgDetails } = result;
        const tenderTeamId = await this.resolveRequestTeamId(paymentReq);

        const [tlUser] = await this.db
            .select({ name: users.name, mobile: users.mobile, email: users.email })
            .from(users)
            .where(and(eq(users.team, tenderTeamId), eq(users.roleId, 3)))
            .limit(1);

        const [accountsLeader] = await this.db
            .select({ name: users.name, mobile: users.mobile, email: users.email })
            .from(users)
            .where(eq(users.email, 'imran@volksenergie.in'))
            .limit(1);

        const cpContact = await this.resolveBgCoveringLetterCp(bgDetails?.bgClientCp);
        const reference = await this.resolveBgReference(paymentReq);

        const bgNo = String(overrides.bgNo ?? bgDetails?.bgNo ?? '').trim();
        const bgDate = overrides.bgDate ?? bgDetails?.bgDate ?? null;

        const coveringLetterData = {
            date: this.formatDateDDMMYYYY(new Date()),
            cpName: cpContact.name,
            cpDesignation: cpContact.designation,
            courierAddress: this.resolveBgCourierAddress(instrument),
            referenceNo: reference?.value || '',
            referenceLabel: reference?.label || '',
            purpose: formatBgPurpose(bgDetails?.bgPurpose, 'Financial security'),
            bgNo,
            bgDate: this.formatDateDDMMYYYY(bgDate),
            bgExpiryDate: bgDetails?.bgExpiryDate ? this.formatDateDDMMYYYY(bgDetails.bgExpiryDate) : '',
            claimDate: bgDetails?.bgClaim ? this.formatDateDDMMYYYY(bgDetails.bgClaim) : '',
            amount: instrument.amount ? Number(instrument.amount).toLocaleString('en-IN') : '',
            teamLeaderName: tlUser?.name || 'Team Leader',
            teamLeaderPhone: this.formatPhoneWithCountryCode(tlUser?.mobile),
            teamLeaderEmail: tlUser?.email || '',
            accountsLeaderName: accountsLeader?.name || 'Accounts Leader',
            accountsLeaderPhone: this.formatPhoneWithCountryCode(accountsLeader?.mobile),
            accountsLeaderEmail: accountsLeader?.email || 'imran@volksenergie.in',
        };

        const [pdfPath] = await this.pdfGenerator.generatePdfs(
            'bgCoveringLetter',
            { ...coveringLetterData },
            instrumentId,
            'BG'
        );

        if (!pdfPath) {
            throw new Error(`Failed to generate BG covering letter for instrument ${instrumentId}`);
        }

        let envelopePdfPath: string | undefined;
        try {
            const envelopeData = this.buildBgEnvelopeData(instrument);
            const [generatedEnvelope] = await this.pdfGenerator.generatePdfs(
                'bgEnvelopeSlip',
                {
                    data: {
                        ...envelopeData,
                        submission_label: reference?.label || '',
                        submission_ref: reference?.value || '',
                    },
                },
                instrumentId,
                'BG'
            );
            envelopePdfPath = generatedEnvelope ?? undefined;
        } catch (error) {
            this.logger.warn(
                `BG envelope slip generation failed for instrument ${instrumentId}: ${error instanceof Error ? error.message : String(error)}`
            );
        }

        await this.db
            .update(instrumentBgDetails)
            .set({
                coverLetterDocx: pdfPath,
                ...(envelopePdfPath ? { envelopeSlip: envelopePdfPath } : {}),
            })
            .where(eq(instrumentBgDetails.instrumentId, instrumentId));

        this.logger.log(
            `BG covering letter generated for instrument ${instrumentId}: ${pdfPath}${envelopePdfPath ? `, envelope slip: ${envelopePdfPath}` : ''}`
        );
        return { pdfPath, envelopePdfPath };
    }

    async generateBgAuthorizationLetter(
        instrumentId: number,
        persons?: Array<{ name: string; aadharNo: string }>,
    ): Promise<{ pdfPath: string }> {
        const [result] = await this.db
            .select({
                instrument: paymentInstruments,
                bgDetails: instrumentBgDetails,
            })
            .from(paymentInstruments)
            .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!result?.instrument) {
            throw new Error(`Instrument ${instrumentId} not found`);
        }

        const { instrument, bgDetails } = result;
        const normalizedPersons = (Array.isArray(persons) ? persons : bgDetails?.authorizationPersons ?? [])
            .map((person) => ({
                name: String(person?.name ?? '').trim(),
                aadharNo: String(person?.aadharNo ?? (person as any)?.aadhar_no ?? '').trim(),
            }))
            .filter((person) => person.name.length > 0);

        const authorizationLetterData = {
            date: this.formatDateDDMMYYYY(new Date()),
            partyName: bgDetails?.beneficiaryName || '',
            bgAmount: instrument.amount
                ? `${Number(instrument.amount).toLocaleString('en-IN')}/-`
                : '',
            authorizedPersons: normalizedPersons,
        };

        const [pdfPath] = await this.pdfGenerator.generatePdfs(
            'bgAuthorizationLetter',
            { ...authorizationLetterData },
            instrumentId,
            'BG'
        );

        if (!pdfPath) {
            throw new Error(`Failed to generate BG authorization letter for instrument ${instrumentId}`);
        }

        await this.db
            .update(instrumentBgDetails)
            .set({
                authorizationLetterDocx: pdfPath,
                authorizationPersons: normalizedPersons,
            })
            .where(eq(instrumentBgDetails.instrumentId, instrumentId));

        this.logger.log(`BG authorization letter generated for instrument ${instrumentId}: ${pdfPath}`);
        return { pdfPath };
    }

    /**
     * Send email notification for payment instrument (Bank Transfer, Portal Payment)
     */
    async sendPaymentInstrumentEmail(
        instrumentId: number,
        instrumentType: string,
        purpose: string,
        tenderId: number,
        tender: any,
        requestedBy: number
    ): Promise<void> {
        const [instrument] = await this.db
            .select()
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found`);
            return;
        }

        // Get tender team ID
        let tenderTeamId = 1;    
        if (tenderId > 0) {
            const tenderData = await this.db
                .select({ team: tenderInfos.team })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, tenderId))
                .limit(1);
            tenderTeamId = tenderData[0]?.team || 1;
        } else {
            const userData = await this.db
                .select({ team: users.team })
                .from(users)
                .where(eq(users.id, requestedBy))
                .limit(1);
            tenderTeamId = userData[0]?.team || 2;
        }

        const [tlUser] = await this.db
            .select({ name: users.name })
            .from(users)
            .where(
                and(
                    eq(users.team, tenderTeamId),
                    eq(users.roleId, 3)
                )
            )
            .limit(1);

        const mode = instrumentType.toUpperCase();

        const toEmails = await this.getResponsibleUserEmailByMode(mode);

        if (mode === 'BANK TRANSFER') {
            const [btDetails] = await this.db
                .select()
                .from(instrumentTransferDetails)
                .where(eq(instrumentTransferDetails.instrumentId, instrumentId))
                .limit(1);            

            try {
                // From: Requestor — To: BT responsible user
                const result = await this.emailService.sendPaymentEmail({
                    requestId: instrument.requestId,
                    tenderId: tenderId || undefined,
                    eventType: 'BANK_TRANSFER_REQUEST',
                    fromUserId: requestedBy,
                    subject: `Bank Transfer - ${purpose}`,
                    template: 'bank-transfer-request',
                    data: {
                        paymentInstrumentType: instrumentType,
                        tenderNo: tender?.tenderNo || 'NA',
                        tenderName: tender?.tenderName || 'Not specified',
                        dueDateTime: this.formatDateDDMMYYYY(tender?.dueDate),
                        btAccName: btDetails?.accountName || 'Not specified',
                        btAcc: btDetails?.accountNumber || 'Not specified',
                        btIfsc: btDetails?.ifsc || 'Not specified',
                        amount: this.formatCurrency(Number(instrument.amount) || 0),
                        isOthersPurpose: !(tenderId > 0),
                        link: `${this.getFrontendUrl()}/tendering/emds/${instrument.requestId}`,
                        tlName: tlUser?.name || 'Team Leader',
                    },
                    to: [{ type: 'emails', emails: [toEmails] }],
                    cc: [
                        { type: 'role', role: 'Admin', teamId: tenderTeamId },
                        { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                        { type: 'emails', emails: ['accounts@volksenergie.in']},
                    ]
                });
                if (result.success) {
                    this.logger.log(`Bank transfer email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
                } else {
                    this.logger.warn(`Bank transfer email failed for instrument ${instrumentId}: ${result.error}`);
                }
            } catch (error) {
                this.logger.error(`Failed to send bank transfer email for instrument ${instrumentId}:`, error);
            }
        } else if (mode === 'PORTAL PAYMENT') {
            const [portalDetails] = await this.db
                .select()
                .from(instrumentTransferDetails)
                .where(eq(instrumentTransferDetails.instrumentId, instrumentId))
                .limit(1);
                
            try {
                // From: Requestor — To: Portal-Payment responsible user
                const result = await this.emailService.sendPaymentEmail({
                    requestId: instrument.requestId,
                    tenderId: tenderId || undefined,
                    eventType: 'PORTAL_PAYMENT_REQUEST',
                    fromUserId: requestedBy,
                    subject: `Pay on Portal - ${purpose}`,
                    template: 'pay-on-portal-request',
                    data: {
                        portal: portalDetails?.portalName || 'Payment Portal',
                        purpose: purpose,
                        netbanking: portalDetails?.isNetbanking || 'Not specified',
                        debit: portalDetails?.isDebit || 'Not specified',
                        amount: this.formatCurrency(Number(instrument.amount) || 0),
                        isOthersPurpose: !(tenderId > 0),
                        tender_no: tender?.tenderNo || 'NA',
                        tender_name: tender?.tenderName || 'Not specified',
                        dueDate: this.formatDateDDMMYYYY(tender?.dueDate),
                        link: `${this.getFrontendUrl()}/tendering/emds/${instrument.requestId}`,
                        tlName: tlUser?.name || 'Team Leader',
                    },
                    to: [{ type: 'emails', emails: [toEmails] }],
                    cc: [
                        { type: 'role', role: 'Admin', teamId: tenderTeamId },
                        { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                        { type: 'emails', emails: ['accounts@volksenergie.in']},
                    ]
                });
                if (result.success) {
                    this.logger.log(`Portal payment email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
                } else {
                    this.logger.warn(`Portal payment email failed for instrument ${instrumentId}: ${result.error}`);
                }
            } catch (error) {
                this.logger.error(`Failed to send portal payment email for instrument ${instrumentId}:`, error);
            }
        } else if (mode === 'CHEQUE') {
            const [chequeDetails] = await this.db
                .select()
                .from(instrumentChequeDetails)
                .where(eq(instrumentChequeDetails.instrumentId, instrumentId))
                .limit(1);

    let finalPurpose = purpose || 'Payment';
    let finalPartyName = instrument.favouring || 'Not specified';
    let finalChequeDate = this.formatDateDDMMYYYY(instrument.issueDate) || this.formatDateDDMMYYYY(new Date().toISOString());
    let receivingPdfUrl = '';

    const linkedType = chequeDetails?.linkedDdId ? 'DD' : chequeDetails?.linkedFdrId ? 'FDR' : null;
    if (linkedType) {
        finalPurpose = linkedType;
        finalPartyName = `Yourself for ${linkedType}`;
        finalChequeDate = this.formatDateDDMMYYYY(new Date().toISOString());
    }

    // Resolve the team / tender executive for the auto-created cheque mail
    let chequeTeamId = tenderTeamId;
    let chequeTeUserId = requestedBy;
    let teUser: { name: string | null; mobile: string | null } | undefined;
    let chequeTlName = tlUser?.name || 'Team Leader';
    let coordinatorEmail: string | null = null;
    const ceoEmail = 'goyal@volksenergie.in';

    if (linkedType) {
        const [requestRow] = await this.db
            .select({
                requestedBy: paymentRequests.requestedBy,
                projectId: paymentRequests.projectId,
                team: paymentRequests.team,
            })
            .from(paymentRequests)
            .where(eq(paymentRequests.id, instrument.requestId))
            .limit(1);

        let teUserId = requestRow?.requestedBy ?? requestedBy;

        if (tenderId > 0) {
            const [tenderRow] = await this.db
                .select({ teamMember: tenderInfos.teamMember })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, tenderId))
                .limit(1);
            teUserId = tenderRow?.teamMember ?? teUserId;
        } else {
            let teamId: number | null = requestRow?.team ?? null;
            if (!teamId && requestRow?.projectId) {
                const [projectRow] = await this.db
                    .select({ teamName: projects.teamName })
                    .from(projects)
                    .where(eq(projects.id, requestRow.projectId))
                    .limit(1);
                if (projectRow?.teamName) {
                    const [teamRow] = await this.db
                        .select({ id: teams.id })
                        .from(teams)
                        .where(eq(teams.name, projectRow.teamName))
                        .limit(1);
                    teamId = teamRow?.id ?? null;
                }
            }
            chequeTeamId = teamId ?? tenderTeamId;
        }

        const [te] = await this.db
            .select({ name: users.name, mobile: users.mobile })
            .from(users)
            .where(eq(users.id, teUserId))
            .limit(1);
        teUser = te;
        chequeTeUserId = teUserId;

        if (chequeTeamId !== tenderTeamId) {
            const [tl] = await this.db
                .select({ name: users.name })
                .from(users)
                .where(and(eq(users.team, chequeTeamId), eq(users.roleId, 3)))
                .limit(1);
            chequeTlName = tl?.name || chequeTlName;
        }

        coordinatorEmail = await this.recipientResolver.getTeamCoordinator(chequeTeamId);
    }

    try {
        const pdfPaths = await this.pdfGenerator.generatePdfs(
            'chqCret',
            {
                cheque_date: finalChequeDate,
                cheque_amt: instrument.amount,
                cheque_favour: instrument.favouring || 'Not specified',
            },
            instrumentId,
            linkedType || 'CHEQUE'
        );

        if (pdfPaths.length > 0) {
            await this.db
                .update(paymentInstruments)
                .set({ generatedPdf: pdfPaths[0] })
                .where(eq(paymentInstruments.id, instrumentId));

            const apiUrl = this.configService.get<string>('app.apiUrl') || '';
            receivingPdfUrl = `${apiUrl}/payment-requests/instruments/${instrumentId}/pdf`;
        }
    } catch (error) {
        this.logger.error(`Failed to generate receiving PDF for cheque ${instrumentId}:`, error);
    }

            try {
                const emailOptions: any = linkedType
                    ? {
                        requestId: instrument.requestId,
                        tenderId: tenderId || undefined,
                        eventType: 'CHEQUE_REQUEST',
                        fromUserId: chequeTeUserId,
                        subject: `New Cheque - ${finalPurpose}`,
                        template: 'cheque-request-dd',
                        data: {
                            teName: teUser?.name || 'Tender Executive',
                            teMobile: teUser?.mobile || 'Not available',
                            coordinatorEmail: coordinatorEmail || 'Coordinator',
                            ceoEmail,
                            tlName: chequeTlName,
                            purpose: finalPurpose,
                            partyName: finalPartyName,
                            chequeDate: finalChequeDate,
                            amount: this.formatCurrency(Number(instrument.amount) || 0),
                            timeLimit: 3,
                            runnerName: 'Shyam Chand',
                            link: `${this.getFrontendUrl()}/bi-dashboard/cheque/action/${instrumentId}`,
                            receivingPdfUrl,
                        },
                        to: [{ type: 'emails', emails: ['kainaat@volksenergie.in'] }],
                        cc: [
                            { type: 'role', role: 'Coordinator', teamId: chequeTeamId },
                            { type: 'emails', emails: [ceoEmail] },
                            { type: 'emails', emails: ['accounts@volksenergie.in'] },
                            { type: 'role', role: 'Team Leader', teamId: chequeTeamId },
                        ],
                    }
                    : {
                        requestId: instrument.requestId,
                        tenderId: tenderId || undefined,
                        eventType: 'CHEQUE_REQUEST',
                        fromUserId: requestedBy,
                        subject: `New Cheque - ${finalPurpose}`,
                        template: 'cheque-request',
                        data: {
                            purpose: finalPurpose,
                            partyName: finalPartyName,
                            chequeDate: finalChequeDate,
                            amount: this.formatCurrency(Number(instrument.amount) || 0),
                            chequeNeeds: instrument.courierDeadline || 24,
                            link: `${this.getFrontendUrl()}/tendering/emds/${instrument.requestId}`,
                            tlName: tlUser?.name || 'Team Leader',
                            receivingPdfUrl,
                        },
                        to: [{ type: 'emails', emails: [toEmails] }],
                        cc: [
                            { type: 'role', role: 'Admin', teamId: tenderTeamId },
                            { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                            { type: 'emails', emails: ['accounts@volksenergie.in']},
                        ],
                    };

                const result = await this.emailService.sendPaymentEmail(emailOptions);
                if (result.success) {
                    this.logger.log(`Cheque email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
                } else {
                    this.logger.warn(`Cheque email failed for instrument ${instrumentId}: ${result.error}`);
                }
            } catch (error) {
                this.logger.error(`Failed to send cheque email for instrument ${instrumentId}:`, error);
            }
        } else if (mode === 'FDR') {
            // FDR request created directly (no auto-created Cheque).
            // Notify the Accounts team (FDR responsible user) so they can prepare the FDR.
            const [fdrDetails] = await this.db
                .select()
                .from(instrumentFdrDetails)
                .where(eq(instrumentFdrDetails.instrumentId, instrumentId))
                .limit(1);

            const [paymentReq] = await this.db
                .select({
                    requestedBy: paymentRequests.requestedBy,
                    tenderId: paymentRequests.tenderId,
                    projectId: paymentRequests.projectId,
                    projectName: paymentRequests.projectName,
                    tenderNo: paymentRequests.tenderNo,
                    dueDate: paymentRequests.dueDate,
                    team: paymentRequests.team,
                })
                .from(paymentRequests)
                .where(eq(paymentRequests.id, instrument.requestId))
                .limit(1);

            // Team that owns this request (project team for project-based FDRs).
            const fdrTeamId = await this.resolveRequestTeamId(paymentReq ?? {});

            let requesterName = 'Tender Executive';
            if (paymentReq?.requestedBy) {
                const [requester] = await this.db
                    .select({ name: users.name })
                    .from(users)
                    .where(eq(users.id, paymentReq.requestedBy))
                    .limit(1);
                requesterName = requester?.name || requesterName;
            }

            const courierAddr = instrument.courierAddressJson as Record<string, any> | null;
            // Courier block in the mail shows only the postal address — no
            // recipient name / organisation / phone.
            const courierAddress = courierAddr
                ? [
                    courierAddr.line1,
                    courierAddr.line2,
                    courierAddr.city,
                    [courierAddr.state, courierAddr.pincode].filter(Boolean).join(' - '),
                ]
                    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
                    .join('\n')
                : (instrument.courierAddress ?? 'Not specified');

            // Tender / WO name: tender first, then the project name, else NA.
            const rawName = (tender?.tenderName || paymentReq?.projectName || '').trim();
            const hasName = !!rawName && rawName.toUpperCase() !== 'NA';

            const rawPurpose = (fdrDetails?.fdrPurpose || purpose || '').trim();
            const isBgPurpose = rawPurpose.toUpperCase() === 'BANK_GUARANTEE';
            const purposeLabel = formatFdrPurpose(rawPurpose, purpose || 'Other Payment');

            // "Request for FDR - <Purpose> - <Name>" — the name is NA for
            // accounts/admin FDRs and for FDRs raised against a BG.
            const subjectName = isBgPurpose || !hasName ? 'NA' : rawName;

            // FDR expiry: for BG-linked FDRs, the BG claim period expiry wins.
            let fdrExpiryDate: Date | string | null = fdrDetails?.fdrExpiryDate ?? null;
            if (isBgPurpose) {
                const [bgDetails] = await this.db
                    .select({
                        claimExpiryDate: instrumentBgDetails.claimExpiryDate,
                        bgClaim: instrumentBgDetails.bgClaim,
                    })
                    .from(instrumentBgDetails)
                    .innerJoin(paymentInstruments, eq(paymentInstruments.id, instrumentBgDetails.instrumentId))
                    .where(and(
                        eq(paymentInstruments.requestId, instrument.requestId),
                        eq(paymentInstruments.instrumentType, 'BG'),
                        eq(paymentInstruments.isActive, true),
                    ))
                    .limit(1);
                fdrExpiryDate = bgDetails?.claimExpiryDate || bgDetails?.bgClaim || fdrExpiryDate;
            }

            const requestedHours = Number(fdrDetails?.fdrNeeds) || Number(instrument.courierDeadline) || 24;
            const timeLimit = isBgPurpose ? 12 : requestedHours;

            const dueDate =
                tender?.dueDate ||
                paymentReq?.dueDate ||
                (courierAddr?.delDate ? new Date(courierAddr.delDate) : null);
            const dueDateTime = dueDate
                ? `${this.formatDateDDMMYYYY(dueDate)} 18:00`
                : 'the due date';

            // Letters attached to the create-request mail (BG style): a covering
            // letter and an authorization letter for collecting the FDR from the
            // AU Bank branch. Both are persisted on instrument_fdr_details so the
            // dashboard can re-use them later.
            const attachmentLinks: Array<{ label: string; url: string }> = [];
            const addAttachmentLink = (label: string, filePath: string) => {
                const url = this.buildPublicFileUrl(filePath);
                if (!url || attachmentLinks.some((link) => link.url === url)) {
                    return;
                }
                attachmentLinks.push({ label, url });
            };

            const [tlContact] = await this.db
                .select({ name: users.name, mobile: users.mobile, email: users.email })
                .from(users)
                .where(
                    and(
                        eq(users.team, fdrTeamId),
                        eq(users.roleId, 3)
                    )
                )
                .limit(1);

            // Accounts Leader shown in the cover letter signature block.
            const [accountsLeader] = await this.db
                .select({ name: users.name, mobile: users.mobile, email: users.email })
                .from(users)
                .where(eq(users.email, 'imran@volksenergie.in'))
                .limit(1);

            const fdrReference = await this.resolveBgReference({
                tenderNo: paymentReq?.tenderNo,
                projectId: paymentReq?.projectId,
                tenderId,
            });

            const fdrAmount = instrument.amount ? Number(instrument.amount).toLocaleString('en-IN') : '';

            // Covering letter addressee = the FDR courier recipient.
            const courierOrg = typeof courierAddr?.org === 'string' ? courierAddr.org.trim() : '';
            const courierName = typeof courierAddr?.name === 'string' ? courierAddr.name.trim() : '';
            const courierAddressLines = courierAddr
                ? [
                    courierAddr.line1,
                    courierAddr.line2,
                    courierAddr.city,
                    [courierAddr.state, courierAddr.pincode].filter(Boolean).join(' - '),
                ]
                    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
                    .join('\n')
                : (instrument.courierAddress ?? '').trim();

            try {
                const coveringLetterData = {
                    date: this.formatDateDDMMYYYY(new Date()),
                    courierOrg,
                    courierName,
                    courierAddress: courierAddressLines,
                    referenceNo: fdrReference?.value || '',
                    referenceLabel: fdrReference?.label || '',
                    purpose: purposeLabel,
                    fdrNo: fdrDetails?.fdrNo || '',
                    fdrDate: fdrDetails?.fdrDate ? this.formatDateDDMMYYYY(fdrDetails.fdrDate) : '',
                    fdrExpiryDate: this.formatDateDDMMYYYY(fdrExpiryDate) || 'NA',
                    amount: fdrAmount,
                    teamLeaderName: tlContact?.name || tlUser?.name || 'Team Leader',
                    teamLeaderPhone: this.formatPhoneWithCountryCode(tlContact?.mobile),
                    teamLeaderEmail: tlContact?.email || '',
                    accountsLeaderName: accountsLeader?.name || 'Accounts Leader',
                    accountsLeaderPhone: this.formatPhoneWithCountryCode(accountsLeader?.mobile),
                    accountsLeaderEmail: accountsLeader?.email || 'imran@volksenergie.in',
                };

                const [coverLetterPath] = await this.pdfGenerator.generatePdfs(
                    'fdrCoveringLetter',
                    { ...coveringLetterData },
                    instrumentId,
                    'FDR'
                );

                if (coverLetterPath) {
                    addAttachmentLink('Covering Letter', coverLetterPath);
                    try {
                        await this.db
                            .update(instrumentFdrDetails)
                            .set({ coverLetterPath })
                            .where(eq(instrumentFdrDetails.instrumentId, instrumentId));
                    } catch (persistError) {
                        this.logger.warn(
                            `Failed to persist FDR cover letter path for instrument ${instrumentId}: ${persistError instanceof Error ? persistError.message : String(persistError)}`
                        );
                    }
                }
            } catch (error) {
                this.logger.warn(
                    `FDR covering letter generation failed for instrument ${instrumentId} — sending create mail without it: ${error instanceof Error ? error.message : String(error)}`
                );
            }

            try {
                const authorizationLetterData = {
                    date: this.formatDateDDMMYYYY(new Date()),
                    partyName: isBgPurpose ? 'AU Small Finance Bank Ltd' : (instrument.favouring || ''),
                    fdrAmount: fdrAmount ? `${fdrAmount}/-` : '',
                };

                const [authorizationLetterPath] = await this.pdfGenerator.generatePdfs(
                    'fdrAuthorizationLetter',
                    { ...authorizationLetterData },
                    instrumentId,
                    'FDR'
                );

                if (authorizationLetterPath) {
                    addAttachmentLink('Authorization Letter', authorizationLetterPath);
                    try {
                        await this.db
                            .update(instrumentFdrDetails)
                            .set({ authorizationLetterPath })
                            .where(eq(instrumentFdrDetails.instrumentId, instrumentId));
                    } catch (persistError) {
                        this.logger.warn(
                            `Failed to persist FDR authorization letter path for instrument ${instrumentId}: ${persistError instanceof Error ? persistError.message : String(persistError)}`
                        );
                    }
                }
            } catch (error) {
                this.logger.warn(
                    `FDR authorization letter generation failed for instrument ${instrumentId} — sending create mail without it: ${error instanceof Error ? error.message : String(error)}`
                );
            }

            // Request letter — lien-marking letter addressed to the AU Bank
            // branch, with the FDR details and lien period. Persisted on
            // request_letter_path for later re-use.
            try {
                const letterDate = new Date();
                const lienPeriod = this.resolveLienPeriod(letterDate, fdrExpiryDate);
                const requestLetterPurpose = isBgPurpose
                    ? purposeLabel
                    : rawPurpose.toUpperCase() === 'EMD'
                        ? 'Tender Bidbond EMD'
                        : `Tender Bidbond ${purposeLabel}`;
                const requestLetterBeneficiary = isBgPurpose
                    ? 'AU Small Finance Bank Ltd'
                    : (instrument.favouring || '');
                const requestLetterAmount = instrument.amount
                    ? `${Number(instrument.amount).toLocaleString('en-IN', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                    })}/-`
                    : '';

                const requestLetterData = {
                    date: this.formatDateDDMMYYYY(letterDate),
                    beneficiary: requestLetterBeneficiary,
                    purposeText: requestLetterPurpose,
                    referenceNo: fdrReference?.value || '',
                    referenceLabel: fdrReference?.label || '',
                    amount: requestLetterAmount,
                    lienPeriodText: lienPeriod.text,
                    lienFrom: this.formatDateDDMMYYYYSlash(letterDate),
                    lienTo: this.formatDateDDMMYYYYSlash(fdrExpiryDate),
                };

                const [requestLetterPath] = await this.pdfGenerator.generatePdfs(
                    'fdrRequestLetter',
                    { ...requestLetterData },
                    instrumentId,
                    'FDR'
                );

                if (requestLetterPath) {
                    addAttachmentLink('Request Letter', requestLetterPath);
                    try {
                        await this.db
                            .update(instrumentFdrDetails)
                            .set({ requestLetterPath })
                            .where(eq(instrumentFdrDetails.instrumentId, instrumentId));
                    } catch (persistError) {
                        this.logger.warn(
                            `Failed to persist FDR request letter path for instrument ${instrumentId}: ${persistError instanceof Error ? persistError.message : String(persistError)}`
                        );
                    }
                }
            } catch (error) {
                this.logger.warn(
                    `FDR request letter generation failed for instrument ${instrumentId} — sending create mail without it: ${error instanceof Error ? error.message : String(error)}`
                );
            }

            // FDR form — AU Small Finance Bank term-deposit form with branch,
            // amount, dates, debit account and duration pre-filled.
            try {
                const formDate = new Date();
                const fdrFormData = this.buildFdrFormData(instrument.amount, formDate, fdrExpiryDate);

                const [fdrFormPath] = await this.pdfGenerator.generatePdfs(
                    'fdrForm',
                    { ...fdrFormData },
                    instrumentId,
                    'FDR'
                );

                if (fdrFormPath) {
                    addAttachmentLink('FDR Form', fdrFormPath);
                    try {
                        await this.db
                            .update(instrumentFdrDetails)
                            .set({ fdrFormPath })
                            .where(eq(instrumentFdrDetails.instrumentId, instrumentId));
                    } catch (persistError) {
                        this.logger.warn(
                            `Failed to persist FDR form path for instrument ${instrumentId}: ${persistError instanceof Error ? persistError.message : String(persistError)}`
                        );
                    }
                }
            } catch (error) {
                this.logger.warn(
                    `FDR form generation failed for instrument ${instrumentId} — sending create mail without it: ${error instanceof Error ? error.message : String(error)}`
                );
            }

            // Attachment — envelope slip (PDF) printed and pasted on the
            // dispatch envelope. No letterhead / footer / watermark.
            try {
                const courierJson = (instrument?.courierAddressJson ?? null) as Record<string, any> | null;
                const addressLines: string[] = courierJson
                    ? [
                        courierJson.line1,
                        courierJson.line2,
                        courierJson.city,
                        [courierJson.state, courierJson.pincode].filter(Boolean).join(' - '),
                    ].filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
                    : (instrument?.courierAddress || '')
                        .split(/\r?\n/)
                        .map((line) => line.trim())
                        .filter((line) => line.length > 0);

                const [envelopeSlipPath] = await this.pdfGenerator.generatePdfs(
                    'fdrEnvelopeSlip',
                    {
                        data: {
                            to_name: courierJson?.name || '',
                            to_address_lines: addressLines,
                            contact_number: courierJson?.phone || '',
                            submission_label: fdrReference?.label || '',
                            submission_ref: fdrReference?.value || '',
                        },
                    },
                    instrumentId,
                    'FDR'
                );

                if (envelopeSlipPath) {
                    addAttachmentLink('Envelope Slip', envelopeSlipPath);
                    try {
                        await this.db
                            .update(instrumentFdrDetails)
                            .set({ envelopeSlip: envelopeSlipPath })
                            .where(eq(instrumentFdrDetails.instrumentId, instrumentId));
                    } catch (persistError) {
                        this.logger.warn(
                            `Failed to persist FDR envelope slip path for instrument ${instrumentId}: ${persistError instanceof Error ? persistError.message : String(persistError)}`
                        );
                    }
                }
            } catch (error) {
                this.logger.warn(
                    `FDR envelope slip generation failed for instrument ${instrumentId} — sending create mail without it: ${error instanceof Error ? error.message : String(error)}`
                );
            }

            try {
                const fdrCc: RecipientSource[] = [
                    { type: 'role', role: 'Coordinator', teamId: fdrTeamId },
                    { type: 'emails', emails: ['goyal@volksenergie.in'] },
                    { type: 'emails', emails: ['accounts@volksenergie.in'] },
                    { type: 'role', role: 'Team Leader', teamId: fdrTeamId },
                ];
                const result = await this.emailService.sendPaymentEmail({
                    requestId: instrument.requestId,
                    tenderId: tenderId || undefined,
                    eventType: 'FDR_REQUEST',
                    fromUserId: requestedBy,
                    subject: `Request for FDR - ${purposeLabel} - ${subjectName}`,
                    template: 'fdr-request',
                    data: {
                        recipientName: 'Kailash',
                        purpose: purposeLabel,
                        isBgPurpose,
                        fdrInFavourOf: isBgPurpose
                            ? 'AU Small Finance Bank Ltd'
                            : (instrument.favouring || 'Not specified'),
                        amount: this.formatCurrency(Number(instrument.amount) || 0),
                        fdrExpiryDate: this.formatDateDDMMYYYY(fdrExpiryDate),
                        timeLimit,
                        dueDateTime,
                        stage1Link: `${this.getFrontendUrl()}/bi-dashboard/fdr/action/${instrumentId}?section=accounts-form`,
                        stage2Link: `${this.getFrontendUrl()}/bi-dashboard/fdr/action/${instrumentId}?section=accounts-form-2`,
                        courierAddress,
                        senderName: requesterName,
                        tlName: tlContact?.name || tlUser?.name || 'Team Leader',
                        attachmentLinks,
                    },
                    to: [{ type: 'emails', emails: [toEmails] }],
                    cc: fdrCc,
                });
                if (result.success) {
                    this.logger.log(`FDR request email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
                } else {
                    this.logger.warn(`FDR request email failed for instrument ${instrumentId}: ${result.error}`);
                }
            } catch (error) {
                this.logger.error(`Failed to send FDR request email for instrument ${instrumentId}:`, error);
            }
        } else if (mode === 'BG') {
            try {
                // Fetch BG details
                const [bgDetails] = await this.db
                    .select()
                    .from(instrumentBgDetails)
                    .where(eq(instrumentBgDetails.instrumentId, instrumentId))
                    .limit(1);

                const [paymentReq] = await this.db
                    .select({
                        requestedBy: paymentRequests.requestedBy,
                        tenderId: paymentRequests.tenderId,
                        purpose: paymentRequests.purpose,
                        type: paymentRequests.type,
                        dueDate: paymentRequests.dueDate,
                        createdAt: paymentRequests.createdAt,
                        projectId: paymentRequests.projectId,
                        tenderNo: paymentRequests.tenderNo,
                        projectName: paymentRequests.projectName,
                        senderName: users.name,
                        team: paymentRequests.team,
                    })
                    .from(paymentRequests)
                    .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
                    .where(eq(paymentRequests.id, instrument.requestId))
                    .limit(1);

                if (!paymentReq?.requestedBy) {
                    this.logger.warn(`RequestedBy not found for BG instrument ${instrumentId}`);
                    return;
                }

                const bgDueDate = this.resolveBgDueDate(paymentReq, bgDetails, instrument);
                const dueDateTime = bgDueDate
                    ? `${this.formatDateDDMMYYYY(bgDueDate)} 18:00`
                    : 'the due date';

                // Team that owns this request (project team for project-based BGs).
                const tenderTeamId = await this.resolveRequestTeamId(paymentReq);

                const bgPurposeText = formatBgPurpose(bgDetails?.bgPurpose, 'Financial security');

                const attachmentLinks: Array<{ label: string; url: string }> = [];
                const addAttachmentLink = (label: string, filePath: string) => {
                    const url = this.buildPublicFileUrl(filePath);
                    if (!url || attachmentLinks.some((link) => link.url === url)) {
                        return;
                    }
                    attachmentLinks.push({ label, url });
                };

                // Attachment 1 — the BG Format uploaded in the create form
                // (bgSoftCopy holds the first uploaded file).
                const bgFormatPaths = this.toAttachmentPaths(bgDetails?.bgSoftCopy).filter((path) =>
                    this.resolveUploadAbsolutePath(path),
                );
                bgFormatPaths.forEach((path) => addAttachmentLink('BG Format', path));

                // Attachment 2 — the PO doc uploaded in the BG dashboard form,
                // else the project's WO draft, else the main tender document.
                let supportingDocLabel = '';
                let hasSupportingDoc = false;
                try {
                    const supportingDoc = await this.resolveBgSupportingDocs(paymentReq, bgDetails);
                    supportingDoc.paths.forEach((path) => addAttachmentLink(supportingDoc.label || 'Supporting document', path));
                    supportingDocLabel = supportingDoc.label;
                    hasSupportingDoc = supportingDoc.paths.length > 0;
                } catch (error) {
                    this.logger.warn(
                        `Failed to resolve BG supporting documents for instrument ${instrumentId} — sending create mail without them: ${error instanceof Error ? error.message : String(error)}`
                    );
                }

                const toEmails: RecipientSource[] = [{ type: 'emails', emails: ['imran@volksenergie.in'] }];

                // From: TE (requestedBy)
                const fromUserId = paymentReq.requestedBy;

                // Subject
                const subject = `New Bank Guarantee - ${bgPurposeText}`;

                // CC: Coordinator, CEO, Accounts, TL
                const ccEmails: RecipientSource[] = [
                    { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                    { type: 'emails', emails: ['goyal@volksenergie.in'] },
                    { type: 'emails', emails: ['accounts@volksenergie.in'] },
                    { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                ];

                const beneName = bgDetails?.bgBankAccName?.trim() || '';
                const beneAcc = bgDetails?.bgBankAcc?.trim() || '';
                const beneIfsc = bgDetails?.bgBankIfsc?.trim() || '';
                const beneUniqueCode = bgDetails?.uniqueCode?.trim() || '';
                const hasBeneficiaryAccount = Boolean(beneName || beneAcc || beneIfsc || beneUniqueCode);

                try {
                    this.logger.log(
                        `BG create mail for instrument ${instrumentId}: to=${toEmails.map((r) => (r as { emails?: string[] }).emails?.join(',')).join(',')}, teamId=${tenderTeamId}, links=${attachmentLinks.length}`
                    );
                    const result = await this.emailService.sendPaymentEmail({
                        requestId: instrument.requestId,
                        tenderId: paymentReq.tenderId || undefined,
                        eventType: 'BG_REQUEST',
                        fromUserId,
                        subject,
                        template: 'bg-request',
                        data: {
                            recipientName: 'Imran',
                            senderName: paymentReq.senderName || '',
                            bgPurpose: bgPurposeText,
                            beneficiaryName: bgDetails?.beneficiaryName || '',
                            beneficiaryAddress: bgDetails?.beneficiaryAddress || '',
                            bgExpiryDate: bgDetails?.bgExpiryDate ? this.formatDateDDMMYYYY(bgDetails.bgExpiryDate) : '',
                            claimDate: bgDetails?.bgClaim ? this.formatDateDDMMYYYY(bgDetails.bgClaim) : '',
                            amount: instrument.amount ? Number(instrument.amount).toLocaleString('en-IN') : '',
                            stampPaperValue: bgDetails?.stampCharges || 300,
                            timeLimit: Number(bgDetails?.bgNeeds) || instrument.courierDeadline || 24,
                            dueDateTime,
                            beneName,
                            beneAcc,
                            beneIfsc,
                            uniqueCode: beneUniqueCode,
                            hasBeneficiaryAccount,
                            stage1Link: `${this.getFrontendUrl()}/bi-dashboard/bank-guarantee/action/${instrumentId}?section=accounts-form-1`,
                            actionLink: `${this.getFrontendUrl()}/bi-dashboard/bank-guarantee/action/${instrumentId}?section=accounts-form-2`,
                            actionLinkText: 'Stage 2: After BG Creation',
                            courierAddress: this.resolveBgCourierAddress(instrument),
                            hasBgFormat: bgFormatPaths.length > 0,
                            hasSupportingDoc,
                            supportingDocLabel,
                            attachmentLinks,
                        },
                        to: toEmails,
                        cc: ccEmails,
                    });

                    if (result.success) {
                        this.logger.log(`BG request email sent successfully for instrument ${instrumentId} (logId: ${result.emailLogId})`);
                    } else {
                        this.logger.warn(`BG request email failed for instrument ${instrumentId}: ${result.error}`);
                    }
                } catch (error) {
                    this.logger.error(`Failed to send BG request email for instrument ${instrumentId}:`, error);
                }
            } catch (error) {
                this.logger.error(`Error processing BG request email for instrument ${instrumentId}:`, error);
            }
        } else if (mode === 'SURETY BOND') {
            try {
                const [sbDetails] = await this.db
                    .select()
                    .from(instrumentSuretyBondDetails)
                    .where(eq(instrumentSuretyBondDetails.instrumentId, instrumentId))
                    .limit(1);

                const [paymentReq] = await this.db
                    .select({
                        requestedBy: paymentRequests.requestedBy,
                        tenderId: paymentRequests.tenderId,
                        purpose: paymentRequests.purpose,
                        type: paymentRequests.type,
                        dueDate: paymentRequests.dueDate,
                        createdAt: paymentRequests.createdAt,
                        projectId: paymentRequests.projectId,
                        tenderNo: paymentRequests.tenderNo,
                        projectName: paymentRequests.projectName,
                        senderName: users.name,
                        team: paymentRequests.team,
                    })
                    .from(paymentRequests)
                    .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
                    .where(eq(paymentRequests.id, instrument.requestId))
                    .limit(1);

                if (!paymentReq?.requestedBy) {
                    this.logger.warn(`RequestedBy not found for Surety Bond instrument ${instrumentId}`);
                    return;
                }

                if (paymentReq.type === 'Old Entries') {
                    return;
                }

                const [tender] = paymentReq.tenderId && paymentReq.tenderId > 0
                    ? await this.db
                        .select({
                            tenderNo: tenderInfos.tenderNo,
                            tenderName: tenderInfos.tenderName,
                            dueDate: tenderInfos.dueDate,
                            team: tenderInfos.team,
                        })
                        .from(tenderInfos)
                        .where(eq(tenderInfos.id, paymentReq.tenderId))
                        .limit(1)
                    : [];

                const teamId = await this.resolveRequestTeamId(paymentReq);

                const [tlUser] = await this.db
                    .select({ name: users.name })
                    .from(users)
                    .where(and(eq(users.team, teamId), eq(users.roleId, 3)))
                    .limit(1);

                const dueDateTime = (() => {
                    const raw = tender?.dueDate || paymentReq.dueDate;
                    if (!raw) return '—';
                    const date = new Date(raw);
                    if (Number.isNaN(date.getTime())) return '—';
                    const time = date.toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: true,
                    });
                    return `${this.formatDateDDMMYYYYSlash(date)} ${time}`;
                })();

                const formatAmount = (value: unknown): string => {
                    if (value === null || value === undefined || String(value).trim() === '') return '';
                    const parsed = Number(value);
                    return Number.isFinite(parsed) ? parsed.toLocaleString('en-IN') : '';
                };

                const nbiLinks = this.toAttachmentPaths(sbDetails?.nbiDocument)
                    .map((filePath, index) => ({
                        label: `NBI${index > 0 ? ` ${index + 1}` : ''}`,
                        url: this.buildPublicFileUrl(filePath),
                    }))
                    .filter((link) => link.url);

                const rawPurpose = paymentReq.purpose || 'EMD';
                const purposeText = /pbg|performance/i.test(String(rawPurpose)) ? 'PBG' : 'EMD';

                const result = await this.emailService.sendPaymentEmail({
                    requestId: instrument.requestId,
                    tenderId: paymentReq.tenderId || undefined,
                    eventType: 'SURETY_BOND_REQUEST',
                    fromUserId: paymentReq.requestedBy,
                    subject: `New Surety Bond - ${purposeText}`,
                    template: 'surety-bond-request',
                    data: {
                        recipientName: 'Imran/Accounts team',
                        senderName: paymentReq.senderName || '',
                        tenderNo: tender?.tenderNo || paymentReq.tenderNo || '',
                        tenderName: tender?.tenderName || paymentReq.projectName || '',
                        dueDateTime,
                        bondMode: sbDetails?.bondType || '',
                        bondValidity: sbDetails?.bondValidity ?? '',
                        netPremium: formatAmount(sbDetails?.totalCharges),
                        stampDuty: formatAmount(sbDetails?.stampCharges),
                        processingFee: formatAmount(sbDetails?.processingCharges),
                        actualPremium: formatAmount(sbDetails?.premiumCharges),
                        nbiLinks,
                        hasMakerRequest: Boolean(instrument.makerRequestId),
                        accountsFormLink: `${this.getFrontendUrl()}/bi-dashboard/surety-bond/action/${instrumentId}`,
                        tlName: tlUser?.name || 'Team Leader',
                    },
                    to: [{ type: 'emails', emails: ['imran@volksenergie.in'] }],
                    cc: [
                        { type: 'role', role: 'Coordinator', teamId },
                        { type: 'emails', emails: ['goyal@volksenergie.in'] },
                        { type: 'emails', emails: ['accounts@volksenergie.in'] },
                        { type: 'role', role: 'Team Leader', teamId },
                    ],
                });

                if (result.success) {
                    this.logger.log(`Surety Bond request email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
                } else {
                    this.logger.warn(`Surety Bond request email failed for instrument ${instrumentId}: ${result.error}`);
                }
            } catch (error) {
                this.logger.error(`Failed to send Surety Bond request email for instrument ${instrumentId}:`, error);
            }
        } else {
            this.logger.log(`Email not supported for instrument type: ${instrumentType}, Mode: ${mode}`);
        }
    }

    async sendSuretyBondAccountsActionEmail(
        instrumentId: number,
        decision: 'Accepted' | 'Rejected',
        options: { utr?: string | null; reason?: string | null; remarks?: string | null; paymentDateTime?: Date | string | null } = {},
    ): Promise<void> {
        try {
            const [row] = await this.db
                .select({
                    requestId: paymentInstruments.requestId,
                    makerRequestId: paymentInstruments.makerRequestId,
                    tenderId: paymentRequests.tenderId,
                    requestedBy: paymentRequests.requestedBy,
                    requestedByName: users.name,
                    requestType: paymentRequests.type,
                    requestTenderNo: paymentRequests.tenderNo,
                    requestProjectName: paymentRequests.projectName,
                    requestTeam: paymentRequests.team,
                    projectId: paymentRequests.projectId,
                    tenderNo: tenderInfos.tenderNo,
                    tenderName: tenderInfos.tenderName,
                    dueDate: tenderInfos.dueDate,
                })
                .from(paymentInstruments)
                .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
                .leftJoin(users, eq(users.id, paymentRequests.requestedBy))
                .leftJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
                .where(eq(paymentInstruments.id, instrumentId))
                .limit(1);

            if (!row) {
                this.logger.warn(`Surety Bond instrument ${instrumentId} not found for accounts action email`);
                return;
            }

            if (row.requestType === 'Old Entries' || !row.requestedBy) {
                return;
            }

            const [sender] = await this.db
                .select({ id: users.id })
                .from(users)
                .where(eq(users.email, 'imran@volksenergie.in'))
                .limit(1);

            if (!sender) {
                this.logger.warn('Surety Bond accounts action email skipped: Imran user not found');
                return;
            }

            const teamId = await this.resolveRequestTeamId({
                tenderId: row.tenderId,
                projectId: row.projectId,
                team: row.requestTeam,
                requestedBy: row.requestedBy,
            });

            const isAccepted = decision === 'Accepted';
            const statusText = isAccepted ? 'accepted' : 'rejected';

            const result = await this.emailService.sendPaymentEmail({
                requestId: row.requestId,
                tenderId: row.tenderId || undefined,
                eventType: isAccepted ? 'SURETY_BOND_ACCOUNTS_ACCEPTED' : 'SURETY_BOND_ACCOUNTS_REJECTED',
                fromUserId: sender.id,
                subject: `Surety Bond - ${decision}`,
                template: 'surety-bond-accounts-action',
                data: {
                    recipientName: row.requestedByName || 'Tender Executive',
                    tenderNo: row.tenderNo || row.requestTenderNo || '',
                    tenderName: row.tenderName || row.requestProjectName || '',
                    statusText,
                    isAccepted,
                    utr: options.utr || '',
                    remarks: options.remarks || '',
                    reason: options.reason || '',
                    uploadLink: `${this.getFrontendUrl()}/tendering/emds-tenderfees/surety-bond-documents/${instrumentId}`,
                },
                to: [{ type: 'user', userId: row.requestedBy }],
                cc: [
                    { type: 'role', role: 'Coordinator', teamId },
                    { type: 'emails', emails: ['goyal@volksenergie.in'] },
                    { type: 'emails', emails: ['accounts@volksenergie.in'] },
                    { type: 'role', role: 'Team Leader', teamId },
                ],
            });

            if (result.success) {
                this.logger.log(`Surety Bond accounts ${statusText} email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
            } else {
                this.logger.warn(`Surety Bond accounts ${statusText} email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send Surety Bond accounts action email for instrument ${instrumentId}:`, error);
        }
    }

    async sendBtActionEmail(
        instrumentId: number,
        purpose: string,
        btReq: 'Accepted' | 'Rejected',
        paymentDateTime?: string,
        utrNo?: string,
        utrMessage?: string,
        rejectionReason?: string
    ): Promise<void> {
        const [instrument] = await this.db
            .select({ 
                requestId: paymentInstruments.requestId,
                tenderId: paymentRequests.tenderId,
                requestedBy: paymentRequests.requestedBy 
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found for BT action email`);
            return;
        }

        if (!instrument.requestedBy) {
            this.logger.warn(`RequestedBy not found for instrument ${instrumentId}`);
            return;
        }

        const [requestedUser] = await this.db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.id, instrument.requestedBy))
            .limit(1);

        if (!requestedUser?.email) {
            this.logger.warn(`RequestedBy user not found for instrument ${instrumentId}`);
            return;
        }

        let tenderNo = 'NA';
        let tenderName = 'Not specified';
        if (instrument.tenderId) {
            const [tender] = await this.db
                .select({ tenderNo: tenderInfos.tenderNo, tenderName: tenderInfos.tenderName })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, instrument.tenderId))
                .limit(1);
            if (tender) {
                tenderNo = tender.tenderNo || 'NA';
                tenderName = tender.tenderName || 'Not specified';
            }
        }

        const status = btReq === 'Accepted' ? 'accepted' : 'rejected';

        const tenderTeamId = await this.getTenderTeamId(instrument.tenderId || 0, instrument.requestedBy || 0);

        try {
            // From: BT responsible user — To: Requestor
            const result = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: instrument.tenderId || undefined,
                eventType: 'BT_ACTION',
                fromUserId: await this.getResponsibleUserIdByMode('BANK_TRANSFER') ?? 33,
                subject: `Payment via Bank Transfer ${purpose}`,
                template: 'bt-action',
                data: {
                    tenderExecutive: requestedUser.name,
                    paymentInstrument: 'Bank Transfer',
                    tenderNo,
                    tenderName,
                    status,
                    paymentDateTime: this.formatDateDDMMYYYY(paymentDateTime) || '',
                    utr: utrNo || '',
                    utrMessage: utrMessage || '',
                    rejectionReason: rejectionReason || '',
                    senderName: 'Accounts Team',
                },
                to: [{ type: 'emails', emails: [requestedUser.email] }],
                cc: [
                    { type: 'role', role: 'Admin', teamId: tenderTeamId },
                    { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                    { type: 'emails', emails: ['accounts@volksenergie.in']},
                ],
            });

            if (result.success) {
                this.logger.log(`BT action email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
            } else {
                this.logger.warn(`BT action email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send BT action email for instrument ${instrumentId}:`, error);
        }
    }

    async sendPopActionEmail(
        instrumentId: number,
        purpose: string,
        popReq: 'Accepted' | 'Rejected',
        paymentDateTime?: string,
        utrNo?: string,
        utrMessage?: string,
        rejectionReason?: string

    ): Promise<void> {
        const [instrument] = await this.db
            .select({ 
                requestId: paymentInstruments.requestId,
                tenderId: paymentRequests.tenderId,
                requestedBy: paymentRequests.requestedBy,
                legacyData: paymentInstruments.legacyData,
                generatedPdf: paymentInstruments.generatedPdf,
                instrumentPurpose: paymentInstruments.purpose,
                requestPurpose: paymentRequests.purpose,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found for POP action email`);
            return;
        }

        if (!instrument.requestedBy) {
            this.logger.warn(`RequestedBy not found for instrument ${instrumentId}`);
            return;
        }

        const [requestedUser] = await this.db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.id, instrument.requestedBy))
            .limit(1);

        if (!requestedUser?.email) {
            this.logger.warn(`RequestedBy user not found for instrument ${instrumentId}`);
            return;
        }

        let tenderNo = 'NA';
        let tenderName = 'Not specified';
        if (instrument.tenderId) {
            const [tender] = await this.db
                .select({ tenderNo: tenderInfos.tenderNo, tenderName: tenderInfos.tenderName })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, instrument.tenderId))
                .limit(1);
            if (tender) {
                tenderNo = tender.tenderNo || 'NA';
                tenderName = tender.tenderName || 'Not specified';
            }
        }

        const status = popReq === 'Accepted' ? 'accepted' : 'rejected';

        const displayPurpose = purpose || instrument.instrumentPurpose || instrument.requestPurpose || 'Payment';

        // Get payment proof path (from legacyData or generatedPdf)
        const legacyData = instrument.legacyData as Record<string, any> | null;
        const paymentProofPath = legacyData?.payment_proof || instrument.generatedPdf || undefined;
        const apiUrl = this.configService.get<string>('app.apiUrl') || '';
        const paymentProofUrl = paymentProofPath ? `${apiUrl}/files/serve/${paymentProofPath}` : '';

        const tenderTeamId = await this.getTenderTeamId(instrument.tenderId || 0, instrument.requestedBy || 0);

        try {
            // From: Portal-Payment responsible user — To: Requestor
            const result = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: instrument.tenderId || undefined,
                eventType: 'POP_ACTION',
                fromUserId: await this.getResponsibleUserIdByMode('PORTAL_PAYMENT') ?? 33,
                subject: `Payment on Portal - ${displayPurpose}`,
                template: 'pop-action',
                data: {
                    tenderExecutive: requestedUser.name,
                    status,
                    paymentDateTime: this.formatDateDDMMYYYY(paymentDateTime) || '',
                    utr: utrNo || '',
                    utrMessage: utrMessage || '',
                    rejectionReason: rejectionReason || '',
                    senderName: 'Accounts Team',
                    paymentProofUrl,
                },
                to: [{ type: 'emails', emails: [requestedUser.email] }],
                cc: [
                    { type: 'role', role: 'Admin', teamId: tenderTeamId },
                    { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                    { type: 'emails', emails: ['accounts@volksenergie.in']},
                ],
            });

            if (result.success) {
                this.logger.log(`POP action email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
            } else {
                this.logger.warn(`POP action email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send POP action email for instrument ${instrumentId}:`, error);
        }
    }

    async sendBtReturnEmail(
        instrumentId: number,
        returnTransferDate?: string,
        returnUtr?: string
    ): Promise<void> {
        const [instrument] = await this.db
            .select({
                requestId: paymentInstruments.requestId,
                tenderId: paymentRequests.tenderId,
                requestedBy: paymentRequests.requestedBy,
                tenderNo: paymentRequests.tenderNo,
                projectName: paymentRequests.projectName,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found for BT return email`);
            return;
        }

        if (!instrument.requestedBy) {
            this.logger.warn(`RequestedBy not found for instrument ${instrumentId}`);
            return;
        }

        const [requestedUser] = await this.db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.id, instrument.requestedBy))
            .limit(1);

        if (!requestedUser?.email) {
            this.logger.warn(`RequestedBy user not found for instrument ${instrumentId}`);
            return;
        }   

        const tenderTeamId = await this.getTenderTeamId(instrument.tenderId || 0, instrument.requestedBy || 0);

        try {
            // From: BT responsible user — To: Requestor
            const result = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: instrument.tenderId || undefined,
                eventType: 'BT_RETURN',
                fromUserId: await this.getResponsibleUserIdByMode('BANK_TRANSFER') ?? 33,
                subject: `Payment Returned - ${instrument.projectName}`,
                template: 'returned-action',
                data: {
                    tenderExecutive: requestedUser.name,
                    paymentInstrumentType: 'Bank Transfer',
                    tenderName: instrument.projectName || 'NA',
                    tenderNo: instrument.tenderNo || 'NA',
                    returnTransferDate: this.formatDateDDMMYYYY(returnTransferDate) || '',
                    returnUtr: returnUtr || '',
                    senderName: 'Accounts Team',
                },
                to: [{ type: 'emails', emails: [requestedUser.email] }],
                cc: [
                    { type: 'role', role: 'Admin', teamId: tenderTeamId },
                    { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                    { type: 'emails', emails: ['accounts@volksenergie.in']},
                ],
            });

            if (result.success) {
                this.logger.log(`BT return email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
            } else {
                this.logger.warn(`BT return email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send BT return email for instrument ${instrumentId}:`, error);
        }
    }

    async sendPopReturnEmail(
        instrumentId: number,
        returnTransferDate?: string,
        returnUtr?: string
    ): Promise<void> {
        const [instrument] = await this.db
            .select({
                requestId: paymentInstruments.requestId,
                tenderId: paymentRequests.tenderId,
                requestedBy: paymentRequests.requestedBy,
                tenderNo: paymentRequests.tenderNo,
                projectName: paymentRequests.projectName,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found for POP return email`);
            return;
        }

        if (!instrument.requestedBy) {
            this.logger.warn(`RequestedBy not found for instrument ${instrumentId}`);
            return;
        }

        const [requestedUser] = await this.db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.id, instrument.requestedBy))
            .limit(1);

        if (!requestedUser?.email) {
            this.logger.warn(`RequestedBy user not found for instrument ${instrumentId}`);
            return;
        }

        const [transferDetails] = await this.db
            .select({ portalName: instrumentTransferDetails.portalName })
            .from(instrumentTransferDetails)
            .where(eq(instrumentTransferDetails.instrumentId, instrumentId))
            .limit(1);

        const tenderTeamId = await this.getTenderTeamId(instrument.tenderId || 0, instrument.requestedBy || 0);

        try {
            // From: Portal-Payment responsible user — To: Requestor
            const result = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: instrument.tenderId || undefined,
                eventType: 'POP_RETURN',
                fromUserId: await this.getResponsibleUserIdByMode('PORTAL_PAYMENT') ?? 33,
                subject: `Payment Returned - ${instrument.projectName}`,
                template: 'returned-action',
                data: {
                    tenderExecutive: requestedUser.name,
                    paymentInstrumentType: 'Pay on Portal',
                    portalName: transferDetails?.portalName || 'NA',
                    tenderName: instrument.projectName || 'NA',
                    tenderNo: instrument.tenderNo || 'NA',
                    returnTransferDate: this.formatDateDDMMYYYY(returnTransferDate) || '',
                    returnUtr: returnUtr || '',
                    senderName: 'Accounts Team',
                },
                to: [{ type: 'emails', emails: [requestedUser.email] }],
                cc: [
                    { type: 'role', role: 'Admin', teamId: tenderTeamId },
                    { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                    { type: 'emails', emails: ['accounts@volksenergie.in']},
                ],
            });

            if (result.success) {
                this.logger.log(`POP return email sent for instrument ${instrumentId} (logId: ${result.emailLogId})`);
            } else {
                this.logger.warn(`POP return email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send POP return email for instrument ${instrumentId}:`, error);
        }
    }

    async processChequeDueDateReminders() {
        this.logger.log('Processing cheque due date reminders...');

        const cheques = await this.db
            .select({
                instrument: paymentInstruments,
                chequeDetails: instrumentChequeDetails,
                request: paymentRequests,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .innerJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .where(and(
                eq(paymentInstruments.instrumentType, 'Cheque'),
                eq(paymentInstruments.isActive, true),
                ne(paymentInstruments.status, 'ACCOUNTS_FORM_REJECTED'),
                isNull(instrumentChequeDetails.linkedDdId),
                isNull(instrumentChequeDetails.linkedFdrId),
            ));

        this.logger.log(`Found ${cheques.length} active cheques for due date check`);

        const reminderDays = [15, 7, 3, 2, 1];

        for (const cheque of cheques) {
            if (!cheque.chequeDetails.dueDate) {
                this.logger.debug(`Cheque #${cheque.instrument.id} has no due date, skipping`);
                continue;
            }

            const dueDate = new Date(cheque.chequeDetails.dueDate);
            const today = new Date();
            const daysUntilDue = differenceInDays(dueDate, today);

            this.logger.debug(`Cheque #${cheque.instrument.id}: dueDate=${cheque.chequeDetails.dueDate}, today=${today.toISOString()}, daysUntilDue=${daysUntilDue}`);

            if (!reminderDays.includes(daysUntilDue)) {
                this.logger.debug(`Cheque #${cheque.instrument.id}: ${daysUntilDue} days left, not in reminder schedule`);
                continue;
            }

            const { start: dayStart, end: dayEnd } = getIstDayBounds();

            const data = {
                purpose: cheque.chequeDetails.chequeReason || cheque.request.purpose || '',
                chequeNo: cheque.chequeDetails.chequeNo || 'N/A',
                partyName: cheque.instrument.favouring || 'N/A',
                amount: this.formatCurrency(Number(cheque.instrument.amount) || 0),
                dueDate: this.formatDateDDMMYYYY(cheque.chequeDetails.dueDate),
                daysLeft: daysUntilDue,
            };
            const subject = `Cheque Due Date Reminder - ${data.chequeNo} (${data.daysLeft} days left)`;

            const [existingReminder] = await this.db
                .select({ id: emailLogs.id })
                .from(emailLogs)
                .where(and(
                    eq(emailLogs.eventType, 'CHEQUE_DUE_DATE_REMINDER'),
                    gte(emailLogs.createdAt, dayStart),
                    lt(emailLogs.createdAt, dayEnd),
                    eq(emailLogs.subject, subject),
                ))
                .limit(1);

            if (existingReminder) {
                this.logger.log(`Cheque due date reminder already logged today for Cheque #${cheque.instrument.id}, skipping`);
                continue;
            }

            const tenderTeamId = await this.getTenderTeamId(cheque.request.tenderId || 0, cheque.request.requestedBy || 0);

            this.logger.log(`Sending cheque due date reminder for Cheque #${cheque.instrument.id}, ${daysUntilDue} days before due date`);

            try {
                const result = await this.emailService.sendPaymentEmail({
                    requestId: cheque.request.id,
                    tenderId: cheque.request.tenderId || undefined,
                    eventType: 'CHEQUE_DUE_DATE_REMINDER',
                    fromUserId: 8,
                    subject,
                    template: 'cheque-due-date-reminder',
                    data,
                    to: [{ type: 'emails', emails: ['kailash@volksenergie.in'] }],
                    cc: [
                        { type: 'role', role: 'Admin', teamId: tenderTeamId },
                        { type: 'emails', emails: ['accounts@volksenergie.in'] },
                    ],
                });

                if (result.success) {
                    this.logger.log(`Cheque due date reminder sent for Cheque #${cheque.instrument.id} (logId: ${result.emailLogId})`);
                } else {
                    this.logger.warn(`Cheque due date reminder failed for Cheque #${cheque.instrument.id}: ${result.error}`);
                }
            } catch (error) {
                this.logger.error(`Failed to send cheque due date reminder for Cheque #${cheque.instrument.id}:`, error);
            }
        }
    }

    async processBgClaimPeriodReminders() {
        this.logger.log('Processing BG claim period reminders...');

        const bgs = await this.db
            .select({
                instrument: paymentInstruments,
                bgDetails: instrumentBgDetails,
                request: paymentRequests,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .innerJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .where(and(
                eq(paymentInstruments.instrumentType, 'BG'),
                eq(paymentInstruments.isActive, true),
                ne(paymentInstruments.status, 'ACCOUNTS_FORM_REJECTED'),
                notInArray(paymentInstruments.action, [4, 5, 6, 7, 8, 9]),
            ));

        this.logger.log(`Found ${bgs.length} active BGs for claim period check`);

        for (const bg of bgs) {
            if (!bg.instrument.validityDate) {
                this.logger.debug(`BG #${bg.instrument.id} has no validity date, skipping`);
                continue;
            }

            const currentDate = new Date();
            const bgExpiryDate = new Date(bg.instrument.validityDate);

            if (currentDate <= bgExpiryDate) {
                this.logger.debug(`BG #${bg.instrument.id} has not crossed expiry date yet, skipping`);
                continue;
            }

            const tenderId = bg.request.tenderId || 0;
            let user;

            if (tenderId > 0) {
                const [tender] = await this.db
                    .select({ teamMember: tenderInfos.teamMember })
                    .from(tenderInfos)
                    .where(eq(tenderInfos.id, tenderId))
                    .limit(1);

                if (tender?.teamMember) {
                    [user] = await this.db
                        .select()
                        .from(users)
                        .where(and(eq(users.id, Number(tender.teamMember)), eq(users.isActive, true)))
                        .limit(1);
                }
            }

            if (!user && bg.request.requestedBy) {
                [user] = await this.db
                    .select()
                    .from(users)
                    .where(and(eq(users.id, bg.request.requestedBy), eq(users.isActive, true)))
                    .limit(1);
            }

            if (!user) {
                this.logger.warn(`BG #${bg.instrument.id}: No user found for this BG, skipping`);
                continue;
            }

            const apiUrl = this.configService.get<string>('app.apiUrl') || '';
            const baseUrl = apiUrl.replace('/api/v1', '');
            const softCopyUrl = bg.bgDetails.bgSoftCopy
                ? `${baseUrl}/uploads/bi-dashboard/bank-guarantee/${bg.bgDetails.bgSoftCopy}`
                : '';

            const reference = await this.resolveBgReference(bg.request);
            const data = {
                assignee: user.name || 'User',
                referenceLabel: reference?.label || '',
                referenceValue: reference?.value || '',
                bg_no: bg.bgDetails.bgNo || 'N/A',
                favor: bg.instrument.favouring || 'N/A',
                bg_validity: this.formatDateDDMMYYYY(bg.instrument.validityDate),
                bg_claim_period_expiry: bg.instrument.claimExpiryDate
                    ? this.formatDateDDMMYYYY(bg.instrument.claimExpiryDate)
                    : 'N/A',
                amount: this.formatCurrency(Number(bg.instrument.amount) || 0),
                form_link: `${this.getFrontendUrl()}/bi-dashboard/bank-guarantees/${bg.instrument.id}`,
                soft_copy: softCopyUrl,
            };

            const ccEmails = [
                'accounts@volksenergie.in', 'goyal@volksenergie.in', 'kainaat@volksenergie.in',
                'aditya@volksenergie.in', 'arathi@volksenergie.in', 'priyanka@volksenergie.in', 'ahkamul@volksenergie.in',
            ];

            const [sender] = await this.db
                .select({ id: users.id })
                .from(users)
                .where(eq(users.email, 'imran@volksenergie.in'))
                .limit(1);

            this.logger.log(`Sending BG claim period notification for BG #${bg.instrument.id}`);

            try {
                const result = await this.emailService.sendPaymentEmail({
                    requestId: bg.request.id,
                    tenderId: bg.request.tenderId || undefined,
                    eventType: 'BG_CLAIM_PERIOD',
                    fromUserId: sender?.id || 33,
                    subject: `BG Claim Period Notification - ${data.bg_no}`,
                    template: 'bg-claim-period',
                    data,
                    to: [{ type: 'emails', emails: [user.email] }],
                    cc: [{ type: 'emails', emails: ccEmails }],
                });

                if (result.success) {
                    this.logger.log(`BG claim period notification sent for BG #${bg.instrument.id} (logId: ${result.emailLogId})`);
                } else {
                    this.logger.warn(`BG claim period notification failed for BG #${bg.instrument.id}: ${result.error}`);
                }
            } catch (error) {
                this.logger.error(`Failed to send BG claim period notification for BG #${bg.instrument.id}:`, error);
            }
        }
    }

    async processBgExpiryReminders() {
        this.logger.log('Processing BG expiry reminders...');

        const bgs = await this.db
            .select({
                instrument: paymentInstruments,
                bgDetails: instrumentBgDetails,
                request: paymentRequests,
            })
            .from(paymentInstruments)
            .innerJoin(paymentRequests, eq(paymentRequests.id, paymentInstruments.requestId))
            .innerJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
            .where(and(
                eq(paymentInstruments.instrumentType, 'BG'),
                eq(paymentInstruments.isActive, true),
                ne(paymentInstruments.status, 'ACCOUNTS_FORM_REJECTED'),
                notInArray(paymentInstruments.action, [4, 5, 6, 7, 8, 9]),
            ));

        this.logger.log(`Found ${bgs.length} active BGs for expiry reminder check`);

        const reminderDays = [90, 60, 45, 30, 15, 7, 1];

        for (const bg of bgs) {
            if (!bg.instrument.validityDate) {
                this.logger.debug(`BG #${bg.instrument.id} has no validity date, skipping`);
                continue;
            }

            const dueDate = new Date(bg.instrument.validityDate);
            const today = new Date();
            const daysUntilDue = differenceInDays(dueDate, today);

            this.logger.debug(`BG #${bg.instrument.id}: bg_expiry=${bg.instrument.validityDate}, today=${today.toISOString()}, daysUntilDue=${daysUntilDue}`);

            if (!reminderDays.includes(daysUntilDue)) {
                this.logger.debug(`BG #${bg.instrument.id}: ${daysUntilDue} days left, not in reminder schedule`);
                continue;
            }

            const tenderId = bg.request.tenderId || 0;
            let user;

            if (tenderId > 0) {
                const [tender] = await this.db
                    .select({ teamMember: tenderInfos.teamMember })
                    .from(tenderInfos)
                    .where(eq(tenderInfos.id, tenderId))
                    .limit(1);

                if (tender?.teamMember) {
                    [user] = await this.db
                        .select()
                        .from(users)
                        .where(and(eq(users.id, Number(tender.teamMember)), eq(users.isActive, true)))
                        .limit(1);
                }
            }

            if (!user && bg.request.requestedBy) {
                [user] = await this.db
                    .select()
                    .from(users)
                    .where(and(eq(users.id, bg.request.requestedBy), eq(users.isActive, true)))
                    .limit(1);
            }

            if (!user) {
                this.logger.warn(`BG #${bg.instrument.id}: No user found for this BG, skipping`);
                continue;
            }

            const apiUrl = this.configService.get<string>('app.apiUrl') || '';
            const baseUrl = apiUrl.replace('/api/v1', '');
            const softCopyUrl = bg.bgDetails.bgSoftCopy
                ? `${baseUrl}/uploads/bi-dashboard/bank-guarantee/${bg.bgDetails.bgSoftCopy}`
                : '';

            const reference = await this.resolveBgReference(bg.request);
            const data = {
                days: daysUntilDue,
                assignee: user.name || 'User',
                referenceLabel: reference?.label || '',
                referenceValue: reference?.value || '',
                bg_no: bg.bgDetails.bgNo || 'N/A',
                project_name: bg.request.projectName || 'N/A',                favor: bg.instrument.favouring || 'N/A',
                bg_validity: this.formatDateDDMMYYYY(bg.instrument.validityDate),
                bg_claim_period_expiry: bg.instrument.claimExpiryDate
                    ? this.formatDateDDMMYYYY(bg.instrument.claimExpiryDate)
                    : 'N/A',
                amount: this.formatCurrency(Number(bg.instrument.amount) || 0),
                form_link: `${this.getFrontendUrl()}/bi-dashboard/bank-guarantees/${bg.instrument.id}`,
                soft_copy: softCopyUrl,
            };

            const ccEmails = [
                'accounts@volksenergie.in', 'goyal@volksenergie.in', 'kainaat@volksenergie.in',
                'aditya@volksenergie.in', 'arathi@volksenergie.in', 'priyanka@volksenergie.in', 'ahkamul@volksenergie.in',
            ];

            const tenderTeamId = await this.resolveRequestTeamId(bg.request);

            const ccSources: any[] = [
                { type: 'emails', emails: ccEmails },
                { type: 'role', role: 'Admin', teamId: tenderTeamId },
                { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
            ];

            const [sender] = await this.db
                .select({ id: users.id })
                .from(users)
                .where(eq(users.email, 'imran@volksenergie.in'))
                .limit(1);

            this.logger.log(`Sending BG claim period notification for BG #${bg.instrument.id}`);

            try {
                const result = await this.emailService.sendPaymentEmail({
                    requestId: bg.request.id,
                    tenderId: bg.request.tenderId || undefined,
                    eventType: 'BG_CLAIM_PERIOD',
                    fromUserId: sender?.id || 33,
                    subject: `BG Claim Period Notification - ${data.bg_no}`,
                    template: 'bg-claim-period',
                    data,
                    to: [{ type: 'emails', emails: [user.email] }],
                    cc: ccSources,
                });

                if (result.success) {
                    this.logger.log(`BG claim period notification sent for BG #${bg.instrument.id} (logId: ${result.emailLogId})`);
                } else {
                    this.logger.warn(`BG claim period notification failed for BG #${bg.instrument.id}: ${result.error}`);
                }
            } catch (error) {
                this.logger.error(`Failed to send BG claim period notification for BG #${bg.instrument.id}:`, error);
            }
        }
    }

    /**
     * Send BG rejection email when Accounts Form 1 is rejected
     */
    async sendBgRejectedEmail(instrumentId: number): Promise<void> {
        this.logger.log(`Sending BG rejection email for instrument ${instrumentId}`);
        // Fetch instrument + payment request + BG details
        const [instrument] = await this.db
            .select()
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found for BG rejection email`);
            return;
        }

        const [paymentReq] = await this.db
            .select({
                requestedBy: paymentRequests.requestedBy,
                tenderId: paymentRequests.tenderId,
                purpose: paymentRequests.purpose,
                tenderNo: paymentRequests.tenderNo,
                projectId: paymentRequests.projectId,
                team: paymentRequests.team,
            })
            .from(paymentRequests)
            .where(eq(paymentRequests.id, instrument.requestId))
            .limit(1);

        if (!paymentReq?.requestedBy) {
            this.logger.warn(`RequestedBy not found for BG instrument ${instrumentId}`);
            return;
        }

        // Get TE name and email
        const [teUser] = await this.db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.id, paymentReq.requestedBy))
            .limit(1);

        if (!teUser?.email) {
            this.logger.warn(`TE email not found for BG instrument ${instrumentId}`);
            return;
        }

        const tenderTeamId = await this.resolveRequestTeamId(paymentReq);

        // Get TL user
        const [tlUser] = await this.db
            .select({ name: users.name })
            .from(users)
            .where(
                and(
                    eq(users.team, tenderTeamId),
                    eq(users.roleId, 3)
                )
            )
            .limit(1);

        // Get BG details for purpose
        const [bgDetails] = await this.db
            .select()
            .from(instrumentBgDetails)
            .where(eq(instrumentBgDetails.instrumentId, instrumentId))
            .limit(1);

        // Get CC emails
        const ccEmails: RecipientSource[] = [
            { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
            { type: 'emails', emails: ['goyal@volksenergie.in'] },
            { type: 'emails', emails: ['accounts@volksenergie.in'] },
            { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
        ];

        try {
            const rejectedFromUserId =
                (await this.db.select({ id: users.id }).from(users).where(eq(users.email, 'imran@volksenergie.in')) as any)[0]?.id ?? 33;
            const reference = await this.resolveBgReference(paymentReq);
            const result = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: paymentReq.tenderId || undefined,
                eventType: 'BG_REJECTED',
                fromUserId: rejectedFromUserId,
                subject: `Bank Guarantee rejected - ${formatBgPurpose(bgDetails?.bgPurpose, 'Financial security')}`,
                template: 'bg-rejected',
                data: {
                    teName: teUser.name || 'Tender Executive',
                    referenceLabel: reference?.label || '',
                    referenceValue: reference?.value || '',
                    reason: instrument.rejectionReason || '',
                    purpose: formatBgPurpose(bgDetails?.bgPurpose, 'Financial security'),
                },
                to: [{ type: 'emails', emails: [teUser.email] }],
                cc: ccEmails,
            });

            if (result.success) {
                this.logger.log(`BG rejection email sent successfully for instrument ${instrumentId} (logId: ${result.emailLogId})`);
            } else {
                this.logger.warn(`BG rejection email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send BG rejection email for instrument ${instrumentId}:`, error);
        }
    }

    async sendBgCreatedCourieredEmail(instrumentId: number): Promise<void> {
        this.logger.log(`Sending BG creation and couriered email for instrument ${instrumentId}`);

        const [instrument] = await this.db
            .select()
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found for BG creation couriered email`);
            return;
        }

        const [paymentReq] = await this.db
            .select({
                requestedBy: paymentRequests.requestedBy,
                tenderId: paymentRequests.tenderId,
                purpose: paymentRequests.purpose,
                tenderNo: paymentRequests.tenderNo,
                projectId: paymentRequests.projectId,
                team: paymentRequests.team,
            })
            .from(paymentRequests)
            .where(eq(paymentRequests.id, instrument.requestId))
            .limit(1);

        if (!paymentReq?.requestedBy) {
            this.logger.warn(`RequestedBy not found for BG instrument ${instrumentId}`);
            return;
        }

        const [teUser] = await this.db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.id, paymentReq.requestedBy))
            .limit(1);

        if (!teUser?.email) {
            this.logger.warn(`TE email not found for BG instrument ${instrumentId}`);
            return;
        }

        const tenderTeamId = await this.resolveRequestTeamId(paymentReq);

        const [bgDetails] = await this.db
            .select()
            .from(instrumentBgDetails)
            .where(eq(instrumentBgDetails.instrumentId, instrumentId))
            .limit(1);

        const [sender] = await this.db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, 'imran@volksenergie.in'))
            .limit(1);

        const ccEmails: RecipientSource[] = [
            { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
            { type: 'emails', emails: ['goyal@volksenergie.in'] },
            { type: 'emails', emails: ['accounts@volksenergie.in'] },
            { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
        ];

        const attachmentItems = this.buildBgCreatedAttachmentItems(bgDetails);

        const stagedAttachments = this.stageBgMailAttachments(instrumentId, attachmentItems);
        const attachmentNames = stagedAttachments.map((attachment) => attachment.name);
        const attachedGroups = new Set(
            attachmentNames.map((name) => name.replace(/ \(\d+\)$/, '')),
        );

        try {
            const reference = await this.resolveBgReference(paymentReq);
            const result = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: paymentReq.tenderId || undefined,
                eventType: 'BG_CREATED_COURIERED',
                fromUserId: sender?.id ?? 33,
                subject: `New BG created and Couriered - ${formatBgPurpose(bgDetails?.bgPurpose, 'Financial security')}`,
                template: 'bg-created-couriered',
                data: {
                    teName: teUser.name || 'Tender Executive',
                    referenceLabel: reference?.label || '',
                    referenceValue: reference?.value || '',
                    purpose: formatBgPurpose(bgDetails?.bgPurpose, 'Financial security'),
                    courierRequestNo: instrument.reqNo || '',
                    remarks: bgDetails?.bg2Remark || '',
                    hasSignedCoveringLetter: attachedGroups.has('Signed Covering Letter'),
                    hasSoftCopy: attachedGroups.has('Soft Copy of BG'),
                },
                to: [{ type: 'emails', emails: [teUser.email] }],
                cc: ccEmails,
                attachments: {
                    files: stagedAttachments.map((attachment) => attachment.path),
                },
            });

            if (result.success) {
                this.logger.log(`BG creation and couriered email sent successfully for instrument ${instrumentId} (logId: ${result.emailLogId})`);
            } else {
                this.logger.warn(`BG creation and couriered email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send BG creation and couriered email for instrument ${instrumentId}:`, error);
        }
    }

    async sendBgBankRequestEmail(instrumentId: number): Promise<void> {
        try {
            this.logger.log(`Preparing BG bank request email for instrument ${instrumentId}`);

            const [result] = await this.db
                .select({
                    instrument: paymentInstruments,
                    request: paymentRequests,
                    bgDetails: instrumentBgDetails,
                })
                .from(paymentInstruments)
                .innerJoin(paymentRequests, eq(paymentInstruments.requestId, paymentRequests.id))
                .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
                .where(eq(paymentInstruments.id, instrumentId))
                .limit(1);

            if (!result || !result.instrument) {
                this.logger.warn(`BG bank request email skipped: instrument ${instrumentId} not found`);
                return;
            }

            const { instrument, request, bgDetails } = result;

            if (!bgDetails) {
                this.logger.warn(`BG bank request email skipped: no BG details found for instrument ${instrumentId}`);
                return;
            }

            const bankMailIds = this.normalizeMailIds(bgDetails.bankMailIds);

            if (bankMailIds.length === 0) {
                this.logger.warn(
                    `BG bank request email skipped: no bank mail ids saved for instrument ${instrumentId}`,
                );
                return;
            }

            const toEmails: RecipientSource[] = [{ type: 'emails', emails: bankMailIds }];

            const tenderTeamId = await this.resolveRequestTeamId(request);

            const ccSources: RecipientSource[] = [
                { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                { type: 'emails', emails: ['accounts@volksenergie.in'] },
            ];

            const bankMailIdsCc = this.normalizeMailIds(bgDetails.bankMailIdsCc);

            if (bankMailIdsCc.length > 0) {
                ccSources.push({ type: 'emails', emails: bankMailIdsCc });
            }

            const { items: attachmentItems, supportingDocName } = await this.buildBgBankRequestAttachmentItems(
                request,
                bgDetails,
            );
            const reference = await this.resolveBgReference(request);

            const stagedAttachments = this.stageBgMailAttachments(instrumentId, attachmentItems);
            const attachmentFiles = stagedAttachments.map((attachment) => attachment.path);
            const attachmentNames = stagedAttachments.map((attachment) => attachment.name);
            const attachedGroups = new Set(
                attachmentNames.map((name) => name.replace(/ \(\d+\)$/, '')),
            );

            let fromUserId: number;

            const [ceoUser] = await this.db
                .select({ id: users.id })
                .from(users)
                .where(eq(users.email, 'goyal@volksenergie.in'))
                .limit(1);

            if (ceoUser) {
                fromUserId = ceoUser.id;
            } else {
                this.logger.warn('CEO user not found for BG bank request email, falling back to Imran');
                const [imranUser] = await this.db
                    .select({ id: users.id })
                    .from(users)
                    .where(eq(users.email, 'imran@volksenergie.in'))
                    .limit(1);

                fromUserId = imranUser ? imranUser.id : 33;
            }

            const bgPurpose = bgDetails.bgPurpose
                ? formatBgPurpose(bgDetails.bgPurpose, '')
                : 'Performance Bank Guarantee';
            const beneficiaryName = bgDetails.beneficiaryName || '';
            const timeLimit = Number(bgDetails.bgNeeds) || instrument.courierDeadline || 24;

            const stampCharges = Number(bgDetails.stampCharges);
            const fdrPer = Number(bgDetails.fdrPer);
            const beneName = (bgDetails.bgBankAccName || '').trim();
            const beneAcc = (bgDetails.bgBankAcc || '').trim();
            const beneIfsc = (bgDetails.bgBankIfsc || '').trim();
            const uniqueCode = (bgDetails.uniqueCode || '').trim();

            await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: request.tenderId || undefined,
                eventType: 'BG_BANK_REQUEST',
                template: 'bg-accepted',
                subject: `New Bank Guarantee required in ${timeLimit}Hrs.`,
                fromUserId,
                to: toEmails,
                cc: ccSources,
                data: {
                    bgPurpose,
                    referenceLabel: reference?.label || '',
                    referenceValue: reference?.value || '',
                    beneficiaryName,
                    bgExpiryDate: this.formatDateDDMMYYYY(bgDetails.bgExpiryDate),
                    claimDate: this.formatDateDDMMYYYY(bgDetails.bgClaim),
                    amount: (Number(instrument.amount) || 0).toLocaleString('en-IN'),
                    stampPaperValue: stampCharges > 0 ? stampCharges.toLocaleString('en-IN') : '',
                    fdrMargin: fdrPer > 0 ? `${fdrPer}%` : '',
                    hasBeneficiaryAccount: Boolean(beneName || beneAcc || beneIfsc || uniqueCode),
                    beneName,
                    beneAcc,
                    beneIfsc,
                    uniqueCode,
                    debitAccountNo: '2502245699295242',
                    timeLimit,
                    hasCeoRequestLetter: attachedGroups.has('Request Letter - Signed by CEO'),
                    hasSupportingDoc: attachedGroups.has(supportingDocName),
                    supportingDocName,
                    hasBgFormat: attachedGroups.has('BG Format'),
                    hasFdrCopy: attachedGroups.has('FDR Copy'),
                },
                attachments: { files: attachmentFiles },
            });

            this.logger.log(
                `BG bank request email sent for instrument ${instrumentId} to ${bankMailIds.join(', ')}`,
            );
        } catch (error) {
            this.logger.error(`Failed to send BG bank request email for instrument ${instrumentId}:`, error);
            throw error;
        }
    }

    
    async sendBgCancellationRequestEmail(instrumentId: number): Promise<void> {
        try {
            this.logger.log(`Preparing BG cancellation request email for instrument ${instrumentId}`);

            // Fetch instrument + payment request + BG details
            const [result] = await this.db
                .select({
                    instrument: paymentInstruments,
                    request: paymentRequests,
                    bgDetails: instrumentBgDetails,
                })
                .from(paymentInstruments)
                .innerJoin(paymentRequests, eq(paymentInstruments.requestId, paymentRequests.id))
                .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
                .where(eq(paymentInstruments.id, instrumentId))
                .limit(1);

            if (!result || !result.instrument) {
                this.logger.warn(`BG cancellation request email skipped: instrument ${instrumentId} not found`);
                return;
            }

            const { instrument, request, bgDetails } = result;

            if (!bgDetails) {
                this.logger.warn(
                    `BG cancellation request email skipped: no BG details found for instrument ${instrumentId}`,
                );
                return;
            }

            // Resolve bank "To" mail ids (saved at Form 1 time; YES Bank or PNB depending on the BG)
            const bankMailIds = (bgDetails.bankMailIds || []).filter(
                (email): email is string => typeof email === 'string' && email.trim().length > 0,
            );

            if (bankMailIds.length === 0) {
                this.logger.warn(
                    `BG cancellation request email skipped: no bank mail ids saved for instrument ${instrumentId}`,
                );
                return;
            }

            const toEmails: RecipientSource[] = [{ type: 'emails', emails: bankMailIds }];

            // Resolve tender team for role-based CC recipients
            const tenderTeamId = await this.resolveRequestTeamId(request);

            const ccSources: RecipientSource[] = [
                { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                { type: 'emails', emails: ['accounts@volksenergie.in'] },
            ];

            const bankMailIdsCc = (bgDetails.bankMailIdsCc || []).filter(
                (email): email is string => typeof email === 'string' && email.trim().length > 0,
            );

            if (bankMailIdsCc.length > 0) {
                ccSources.push({ type: 'emails', emails: bankMailIdsCc });
            }

            // Compose shared content fields (raw en-IN formatted numbers; templates carry the "Rs." prefix)
            const bgNo = bgDetails.bgNo || '';
            const fdrNo = bgDetails.fdrNo || '';
            const bgDate = this.formatDateDDMMYYYY(bgDetails.bgDate);
            const amount = (Number(instrument.amount) || 0).toLocaleString('en-IN');
            const fdrAmt = bgDetails.fdrAmt ? (Number(bgDetails.fdrAmt) || 0).toLocaleString('en-IN') : '';
            const bgFavour = bgDetails.beneficiaryName || instrument.favouring || '';
            const bankName = bgDetails.extendedBankName || bgDetails.bankName || '';

            // Generate the "Request Letter on VE Letterhead" PDF (template: req-cancel-letter)
            let requestLetterPath: string | null = null;
            try {
                const letterPaths = await this.pdfGenerator.generatePdfs(
                    'reqCancelLetter',
                    {
                        bank_name: bankName,
                        bg_no: bgNo,
                        bg_date: bgDate,
                        bg_favour: bgFavour,
                        bg_amt: amount,
                        fdr_no: fdrNo,
                        fdr_amt: fdrAmt,
                    },
                    instrumentId,
                    'BG',
                );

                if (letterPaths && letterPaths.length > 0) {
                    requestLetterPath = letterPaths[0];
                }
            } catch (error) {
                this.logger.error(
                    `Failed to generate cancellation request letter PDF for instrument ${instrumentId}:`,
                    error,
                );
            }

            // Attachments: request letter (generated), client covering letter, BG soft copy, FDR soft copy
            const attachmentFiles: string[] = [];

            if (requestLetterPath) {
                attachmentFiles.push(requestLetterPath);
            }

            const coveringLetter = bgDetails.stampCoveringLetter || instrument.coveringLetter;
            attachmentFiles.push(...this.toAttachmentPaths(coveringLetter));

            attachmentFiles.push(...this.toAttachmentPaths(bgDetails.bgSoftCopy));
            attachmentFiles.push(...this.toAttachmentPaths(bgDetails.fdrCopy));

            // Resolve "From" as CEO; fall back to Imran, then hardcoded user id
            let fromUserId: number;

            const [ceoUser] = await this.db
                .select({ id: users.id })
                .from(users)
                .where(eq(users.email, 'goyal@volksenergie.in'))
                .limit(1);

            if (ceoUser) {
                fromUserId = ceoUser.id;
            } else {
                this.logger.warn('CEO user not found for BG cancellation request email, falling back to Imran');
                const [imranUser] = await this.db
                    .select({ id: users.id })
                    .from(users)
                    .where(eq(users.email, 'imran@volksenergie.in'))
                    .limit(1);

                fromUserId = imranUser ? imranUser.id : 33;
            }

            const reference = await this.resolveBgReference(request);

            await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: request.tenderId || undefined,
                eventType: 'BG_CANCELLATION_REQUEST',
                template: 'bg-cancellation-request',
                subject: `Cancellation for BG No. ${bgNo} and FDR No. ${fdrNo}`,
                fromUserId,
                to: toEmails,
                cc: ccSources,
                data: {
                    referenceLabel: reference?.label || '',
                    referenceValue: reference?.value || '',
                    bgNo,
                    bgDate,
                    amount,
                    bgFavour,
                    fdrNo,
                    fdrAmt,
                },
                attachments: { files: attachmentFiles },
            });

            this.logger.log(
                `BG cancellation request email sent for instrument ${instrumentId} to ${bankMailIds.join(', ')}`,
            );
        } catch (error) {
            this.logger.error(`Failed to send BG cancellation request email for instrument ${instrumentId}:`, error);
            throw error;
        }
    }

    /**
     * Send BG extension/modification request email to the bank representative when
     * the request-extension step is submitted (client request letter/email uploaded).
     * From: CEO. To: saved bankMailIds. CC: Coordinator, TL, accounts, bankMailIdsCc.
     * Attaches the generated request letter (VE letterhead), the client request
     * letter/email, the BG soft copy and the FDR soft copy.
     */
    async sendBgExtensionRequestEmail(instrumentId: number): Promise<void> {
        try {
            this.logger.log(`Preparing BG extension request email for instrument ${instrumentId}`);

            // Fetch instrument + payment request + BG details
            const [result] = await this.db
                .select({
                    instrument: paymentInstruments,
                    request: paymentRequests,
                    bgDetails: instrumentBgDetails,
                })
                .from(paymentInstruments)
                .innerJoin(paymentRequests, eq(paymentInstruments.requestId, paymentRequests.id))
                .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
                .where(eq(paymentInstruments.id, instrumentId))
                .limit(1);

            if (!result || !result.instrument) {
                this.logger.warn(`BG extension request email skipped: instrument ${instrumentId} not found`);
                return;
            }

            const { instrument, request, bgDetails } = result;

            if (!bgDetails) {
                this.logger.warn(`BG extension request email skipped: no BG details found for instrument ${instrumentId}`);
                return;
            }

            // Resolve bank "To" mail ids (saved at Form 1 time; YES Bank or PNB depending on the BG)
            const bankMailIds = (bgDetails.bankMailIds || []).filter(
                (email): email is string => typeof email === 'string' && email.trim().length > 0,
            );

            if (bankMailIds.length === 0) {
                this.logger.warn(
                    `BG extension request email skipped: no bank mail ids saved for instrument ${instrumentId}`,
                );
                return;
            }

            const toEmails: RecipientSource[] = [{ type: 'emails', emails: bankMailIds }];

            // Resolve tender team for role-based CC recipients
            const tenderTeamId = await this.resolveRequestTeamId(request);

            const ccSources: RecipientSource[] = [
                { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                { type: 'emails', emails: ['accounts@volksenergie.in'] },
            ];

            const bankMailIdsCc = (bgDetails.bankMailIdsCc || []).filter(
                (email): email is string => typeof email === 'string' && email.trim().length > 0,
            );

            if (bankMailIdsCc.length > 0) {
                ccSources.push({ type: 'emails', emails: bankMailIdsCc });
            }

            // Compose shared content fields (raw en-IN numbers; email body lines carry the "Rs." prefix)
            const bgNo = bgDetails.bgNo || '';
            const bgDate = this.formatDateDDMMYYYY(bgDetails.bgDate);
            const amount = (Number(instrument.amount) || 0).toLocaleString('en-IN');
            const bgFavour = bgDetails.beneficiaryName || instrument.favouring || '';
            const bgExpiryDate = this.formatDateDDMMYYYY(bgDetails.bgExpiryDate);
            const bgClaimDate = this.formatDateDDMMYYYY(bgDetails.bgClaim);
            const bankName = bgDetails.bankName || '';

            // Table cells have no "Rs." prefix in the template, so pass full strings ('' when absent)
            const moneyRs = (value: any): string =>
                value === null || value === undefined || value === ''
                    ? ''
                    : `Rs. ${(Number(value) || 0).toLocaleString('en-IN')}`;
            // The letter PDF prefixes "Rs." on list lines only, so table values there stay raw
            const moneyRaw = (value: any): string =>
                value === null || value === undefined || value === '' ? '' : (Number(value) || 0).toLocaleString('en-IN');

            const stampChargeDeducted = moneyRs(bgDetails.stampChargesDeducted);
            const newStampChargeDeducted = moneyRs(bgDetails.newStampChargeDeducted);
            const newBeneficiaryName = bgDetails.extendedBankName || '';
            const newAmount = moneyRs(bgDetails.extendedAmount);
            const newExpiryDate = this.formatDateDDMMYYYY(bgDetails.extendedValidityDate);
            const newClaimDate = this.formatDateDDMMYYYY(bgDetails.extendedClaimExpiryDate);

            // Generate the "Request Letter on VE Letterhead" PDF (template: req-ext-letter)
            let requestLetterPath: string | null = null;
            try {
                const letterPaths = await this.pdfGenerator.generatePdfs(
                    'reqExtLetter',
                    {
                        bank_name: bankName,
                        bg_no: bgNo,
                        bg_date: bgDate,
                        bg_favour: bgFavour,
                        bg_amt: amount,
                        stamp_charge_deducted: moneyRaw(bgDetails.stampChargesDeducted),
                        new_stamp_charge_deducted: moneyRaw(bgDetails.newStampChargeDeducted),
                        new_bg_bank_name: newBeneficiaryName,
                        new_bg_amt: moneyRaw(bgDetails.extendedAmount),
                        bg_expiry: bgExpiryDate,
                        new_bg_expiry: newExpiryDate,
                        bg_claim: bgClaimDate,
                        new_bg_claim: newClaimDate,
                    },
                    instrumentId,
                    'BG',
                );

                if (letterPaths && letterPaths.length > 0) {
                    requestLetterPath = letterPaths[0];
                }
            } catch (error) {
                this.logger.error(
                    `Failed to generate extension request letter PDF for instrument ${instrumentId}:`,
                    error,
                );
            }

            // Attachments: request letter (generated), client request letter/email, BG soft copy, FDR soft copy
            const attachmentFiles: string[] = [];

            if (requestLetterPath) {
                attachmentFiles.push(requestLetterPath);
            }

            if (bgDetails.extensionLetterPath) {
                attachmentFiles.push(...this.toAttachmentPaths(bgDetails.extensionLetterPath));
            }

            attachmentFiles.push(...this.toAttachmentPaths(bgDetails.bgSoftCopy));
            attachmentFiles.push(...this.toAttachmentPaths(bgDetails.fdrCopy));

            // Resolve "From" as CEO; fall back to Imran, then hardcoded user id
            let fromUserId: number;

            const [ceoUser] = await this.db
                .select({ id: users.id })
                .from(users)
                .where(eq(users.email, 'goyal@volksenergie.in'))
                .limit(1);

            if (ceoUser) {
                fromUserId = ceoUser.id;
            } else {
                this.logger.warn('CEO user not found for BG extension request email, falling back to Imran');
                const [imranUser] = await this.db
                    .select({ id: users.id })
                    .from(users)
                    .where(eq(users.email, 'imran@volksenergie.in'))
                    .limit(1);

                fromUserId = imranUser ? imranUser.id : 33;
            }

            const reference = await this.resolveBgReference(request);

            await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: request.tenderId || undefined,
                eventType: 'BG_EXTENSION_REQUEST',
                template: 'bg-extension-request',
                subject: `Extension/Modification of BG No. ${bgNo}`,
                fromUserId,
                to: toEmails,
                cc: ccSources,
                data: {
                    referenceLabel: reference?.label || '',
                    referenceValue: reference?.value || '',
                    bgNo,
                    bgDate,
                    amount,
                    bgFavour,
                    bgExpiryDate,
                    bgClaimDate,
                    stampChargeDeducted,
                    newStampChargeDeducted,
                    newBeneficiaryName,
                    newAmount,
                    newExpiryDate,
                    newClaimDate,
                },
                attachments: { files: attachmentFiles },
            });

            this.logger.log(
                `BG extension request email sent for instrument ${instrumentId} to ${bankMailIds.join(', ')}`,
            );
        } catch (error) {
            this.logger.error(`Failed to send BG extension request email for instrument ${instrumentId}:`, error);
            throw error;
        }
    }

    async sendBgSubmittedEmail(instrumentId: number): Promise<void> {
        try {
            this.logger.log(`Preparing BG submitted email for instrument ${instrumentId}`);

            const [result] = await this.db
                .select({
                    instrument: paymentInstruments,
                    request: paymentRequests,
                    bgDetails: instrumentBgDetails,
                })
                .from(paymentInstruments)
                .innerJoin(paymentRequests, eq(paymentInstruments.requestId, paymentRequests.id))
                .leftJoin(instrumentBgDetails, eq(instrumentBgDetails.instrumentId, paymentInstruments.id))
                .where(eq(paymentInstruments.id, instrumentId))
                .limit(1);

            if (!result || !result.instrument) {
                this.logger.warn(`BG submitted email skipped: instrument ${instrumentId} not found`);
                return;
            }

            const { instrument, request, bgDetails } = result;

            if (!bgDetails) {
                this.logger.warn(`BG submitted email skipped: no BG details found for instrument ${instrumentId}`);
                return;
            }

            if (!request.requestedBy) {
                this.logger.warn(`BG submitted email skipped: requestedBy not found for instrument ${instrumentId}`);
                return;
            }

            const clientEmails = [
                ...this.normalizeMailIds(bgDetails.bgClientUser),
                ...this.normalizeMailIds(bgDetails.bgClientCp),
                ...this.normalizeMailIds(bgDetails.bgClientFin),
            ].filter(
                (email, index, list) =>
                    list.findIndex((item) => item.toLowerCase() === email.toLowerCase()) === index,
            );

            if (clientEmails.length === 0) {
                this.logger.warn(
                    `BG submitted email skipped: no client/department mail ids saved for instrument ${instrumentId}`,
                );
                return;
            }

            const toEmails: RecipientSource[] = [{ type: 'emails', emails: clientEmails }];

            const tenderTeamId = await this.resolveRequestTeamId(request);

            const [teUser] = await this.db
                .select({ email: users.email })
                .from(users)
                .where(eq(users.id, request.requestedBy))
                .limit(1);

            const ccSources: RecipientSource[] = [
                { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                { type: 'emails', emails: ['goyal@volksenergie.in'] },
                { type: 'emails', emails: ['accounts@volksenergie.in'] },
                { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
            ];

            if (teUser?.email) {
                ccSources.push({ type: 'emails', emails: [teUser.email] });
            }

            const reference = await this.resolveBgReference(request);
            const referenceDate = this.formatDateDDMMYYYY(reference?.date ?? null);

            const { courierProvider, courierDocketNo, courierDocketSlip } =
                await this.resolveBgSubmittedCourier(instrument);

            const attachmentItems = this.buildBgSubmittedAttachmentItems(bgDetails, courierDocketSlip);

            const stagedAttachments = this.stageBgMailAttachments(instrumentId, attachmentItems);
            const attachmentNames = stagedAttachments.map((attachment) => attachment.name);
            const attachedGroups = new Set(
                attachmentNames.map((name) => name.replace(/ \(\d+\)$/, '')),
            );

            const [imranUser] = await this.db
                .select({ id: users.id })
                .from(users)
                .where(eq(users.email, 'imran@volksenergie.in'))
                .limit(1);

            const fromUserId = imranUser ? imranUser.id : 33;

            const purpose = formatBgPurpose(bgDetails.bgPurpose || request.purpose, 'Financial security');
            const referenceLabel = reference?.label || '';
            const referenceValue = reference?.value || '';
            const amount = Number(instrument.amount) || 0;
            const stampPaperValue = Number(bgDetails.stampCharges) || 0;

            const mailResult = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: request.tenderId || undefined,
                eventType: 'BG_SUBMITTED',
                template: 'bg-fdr',
                subject: `Bank Guarantee submitted${referenceValue ? ` - ${referenceValue}` : ''} as ${purpose}`,
                fromUserId,
                to: toEmails,
                cc: ccSources,
                data: {
                    referenceValue,
                    referenceLabel,
                    referenceDate,
                    bgNo: bgDetails.bgNo || '',
                    bgExpiryDate: this.formatDateDDMMYYYY(bgDetails.bgExpiryDate),
                    bgClaimDate: this.formatDateDDMMYYYY(bgDetails.bgClaim),
                    beneficiaryName: instrument.favouring || bgDetails.beneficiaryName || '',
                    amount: amount ? amount.toLocaleString('en-IN') : '',
                    stampPaperValue: stampPaperValue ? stampPaperValue.toLocaleString('en-IN') : '',
                    courierProvider,
                    courierDocketNo,
                    hasCoveringLetter: attachedGroups.has('Covering Letter'),
                    hasSoftCopy: attachedGroups.has('Soft Copy of the BG'),
                    hasDocketSlip: attachedGroups.has('Courier Docket Slip'),
                    hasSfmsConf: attachedGroups.has('SFMS Confirmation'),
                },
                attachments: {
                    files: stagedAttachments.map((attachment) => attachment.path),
                },
            });

            if (mailResult.success) {
                this.logger.log(`BG submitted email sent for instrument ${instrumentId} to ${clientEmails.join(', ')} (logId: ${mailResult.emailLogId})`);
            } else {
                this.logger.warn(
                    `BG submitted email failed for instrument ${instrumentId} to ${clientEmails.join(', ')}: ${mailResult.error}`,
                );
            }
        } catch (error) {
            this.logger.error(`Failed to send BG submitted email for instrument ${instrumentId}:`, error);
            throw error;
        }
    }

    /**
     * Send BG follow-up release email when initiate-followup action is taken
     */
    async sendBgFollowupReleaseEmail(instrumentId: number, clientEmails: string[], clientName: string): Promise<void> {
        this.logger.log(`Sending BG follow-up release email for instrument ${instrumentId}`);

        // Fetch instrument + payment request + BG details
        const [instrument] = await this.db
            .select()
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            this.logger.warn(`Instrument ${instrumentId} not found for BG follow-up release email`);
            return;
        }

        const [paymentReq] = await this.db
            .select({
                requestedBy: paymentRequests.requestedBy,
                tenderId: paymentRequests.tenderId,
                purpose: paymentRequests.purpose,
                tenderNo: paymentRequests.tenderNo,
                projectId: paymentRequests.projectId,
                team: paymentRequests.team,
            })
            .from(paymentRequests)
            .where(eq(paymentRequests.id, instrument.requestId))
            .limit(1);

        if (!paymentReq?.requestedBy) {
            this.logger.warn(`RequestedBy not found for BG instrument ${instrumentId}`);
            return;
        }

        // Get TE name and email
        const [teUser] = await this.db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.id, paymentReq.requestedBy))
            .limit(1);

        if (!teUser?.email) {
            this.logger.warn(`TE email not found for BG instrument ${instrumentId}`);
            return;
        }

        const tenderTeamId = await this.resolveRequestTeamId(paymentReq);

        // Status mapping from BG_STATUSES
        const statusMap: Record<string, string> = {
            [BG_STATUSES.PENDING]: 'Pending',
            [BG_STATUSES.ACCOUNTS_FORM_ACCEPTED]: 'Accepted',
            [BG_STATUSES.ACCOUNTS_FORM_REJECTED]: 'Rejected',
            [BG_STATUSES.BG_CREATED]: 'Created',
            [BG_STATUSES.FDR_DETAILS_CAPTURED]: 'FDR Details Captured',
            [BG_STATUSES.FOLLOWUP_INITIATED]: 'Followup Initiated',
            [BG_STATUSES.EXTENSION_REQUESTED]: 'Extension Requested',
            [BG_STATUSES.RETURN_VIA_COURIER]: 'Courier Returned',
            [BG_STATUSES.CANCELLATION_REQUESTED]: 'Cancellation Request',
            [BG_STATUSES.BG_CANCELLATION_CONFIRMED]: 'Cancelled at Branch',
            [BG_STATUSES.FDR_CANCELLED_CONFIRMED]: 'FDR Cancellation Confirmed',
        };
        const statusLabel = statusMap[instrument.status] || instrument.status || '';

        // Tender no / name from tender infos
        const [tender] = await this.db
            .select({ tenderNo: tenderInfos.tenderNo, tenderName: tenderInfos.tenderName })
            .from(tenderInfos)
            .where(eq(tenderInfos.id, paymentReq.tenderId))
            .limit(1);

        // BG details
        const [bgDetails] = await this.db
            .select()
            .from(instrumentBgDetails)
            .where(eq(instrumentBgDetails.instrumentId, instrumentId))
            .limit(1);

        // Compose email data
        const reference = await this.resolveBgReference(paymentReq);
        const referenceValue = reference?.value || '';
        const referenceLabel = reference?.label || '';
        const data = {
            clientName,
            referenceValue,
            referenceLabel,
            tenderNo: tender?.tenderNo || '',
            tenderName: tender?.tenderName || '',
            status: statusLabel,
            amount: (Number(instrument.amount) || 0).toLocaleString('en-IN'),
            bgNo: bgDetails?.bgNo || '',
            bgValidity: bgDetails?.bgExpiryDate ? this.formatDateDDMMYYYY(bgDetails.bgExpiryDate) : '',
            bgClaimPeriod: bgDetails?.bgClaim ? this.formatDateDDMMYYYY(bgDetails.bgClaim) : '',
            bgFavor: bgDetails?.beneficiaryName || instrument.favouring || '',
        };

        try {
            const followupFromUserId =
                (await this.db.select({ id: users.id }).from(users).where(eq(users.email, 'imran@volksenergie.in')) as any)[0]?.id ?? 33;
            const result = await this.emailService.sendPaymentEmail({
                requestId: instrument.requestId,
                tenderId: paymentReq.tenderId || undefined,
                eventType: 'BG_FOLLOWUP_RELEASE',
                fromUserId: followupFromUserId,
                subject: `Bank Guarantee No. - ${bgDetails?.bgNo || ''} - ${statusLabel}${referenceValue ? ` - ${referenceValue}` : ''} against ${formatBgPurpose(bgDetails?.bgPurpose || paymentReq.purpose, '')}`,
                template: 'bg-followup-release',
                data,
                to: [{ type: 'emails', emails: clientEmails }],
                cc: [
                    { type: 'role', role: 'Coordinator', teamId: tenderTeamId },
                    { type: 'emails', emails: ['goyal@volksenergie.in'] },
                    { type: 'emails', emails: ['accounts@volksenergie.in'] },
                    { type: 'role', role: 'Team Leader', teamId: tenderTeamId },
                    { type: 'emails', emails: [teUser.email] },
                ],
            });

            if (result.success) {
                this.logger.log(`BG follow-up release email sent successfully for instrument ${instrumentId} (logId: ${result.emailLogId})`);
            } else {
                this.logger.warn(`BG follow-up release email failed for instrument ${instrumentId}: ${result.error}`);
            }
        } catch (error) {
            this.logger.error(`Failed to send BG follow-up release email for instrument ${instrumentId}:`, error);
        }
    }
}

