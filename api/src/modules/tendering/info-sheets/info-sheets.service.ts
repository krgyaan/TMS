import { AppLogger } from '@/logger/app-logger.service';
import type { RecipientSource } from '@/modules/email/dto/send-email.dto';
import { EmailService } from '@/modules/email/email.service';
import { RecipientResolver } from '@/modules/email/recipient.resolver';
import { ClientDirectorySyncService } from '@/modules/shared/client-directory/client-directory-sync.service';
import type { TenderInfoSheetPayload } from '@/modules/tendering/info-sheets/dto/info-sheet.dto';
import { TenderStatusHistoryService } from '@/modules/tendering/tender-status-history/tender-status-history.service';
import { TenderInfosService } from '@/modules/tendering/tenders/tenders.service';
import { TimersService } from '@/modules/timers/timers.service';
import { PdfExtractionProducer } from './pdf-extraction.producer';
import type { VolksAiExtractionPayload } from './types/pdf-extraction.types';
import type { DbInstance } from '@db';
import { DRIZZLE } from '@db/database.module';
import { organizations } from '@db/schemas/master/organizations.schema';
import { statuses } from '@db/schemas/master/statuses.schema';
import { websites } from '@db/schemas/master/websites.schema';
import { financeDocuments } from '@db/schemas/shared/finance_docs.schema';
import { pqrDocuments } from '@db/schemas/shared/pqr.schema';
import { tenderClients, tenderFinancialDocuments, tenderInformation, tenderTechnicalDocuments, type TenderClient, type TenderInformation } from '@db/schemas/tendering/tender-info-sheet.schema';
import { tenderExtractions } from '@db/schemas/tendering/tender-extractions.schema';
import { tenderInfos } from '@db/schemas/tendering/tenders.schema';
import { BadRequestException, ConflictException, Inject, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq, inArray, or } from 'drizzle-orm';
import { countExtractionFieldKeys, extractionFieldsUpsertValue } from './extraction-fields-merge';
import { isCurrentEvidenceExtractionVersion, markHistoricalExtractionUnverified } from './extraction-trust';
import { buildFileServeUrl, resolveTenderDocumentPaths } from '@/utils/tender-documents.util';

export type TechnicalDocument = {
    id: number;
    projectName: string | null;
    poDocument: string[] | null;
};
export type FinancialDocument = {
    id: number;
    documentName: string | null;
    documentPath: string[] | null;
};

export type TenderInfoSheetWithRelations = Omit<TenderInformation, 'pbgMode' | 'sdMode'> & {
    pbgMode: string[] | null;
    sdMode: string[] | null;
    clients: TenderClient[];
    technicalWorkOrders: TechnicalDocument[];
    commercialDocuments: FinancialDocument[];
};

export interface ResolvedTenderDocuments {
    schemaVersion: number;
    mainTenderPath: string;
    atcPaths: string[];
    boqPath: string | null;
    otherDocumentsPaths: string[];
}

export const formatCurrency = (
    value: string | number | null | undefined
): string => {
    if (value === null || value === undefined) return '—';
    if (typeof value === 'string' && value.trim() === '') return '—';
    const num = Number(value);
    if (isNaN(num)) return '—';
    if (num === 0) return '0';
    return `₹${num.toLocaleString('en-IN')}`;
};

@Injectable()
export class TenderInfoSheetsService {
    private readonly logger;

    constructor(
        private readonly appLogger: AppLogger,
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly configService: ConfigService,
        private readonly tenderInfosService: TenderInfosService,
        private readonly tenderStatusHistoryService: TenderStatusHistoryService,
        private readonly emailService: EmailService,
        private readonly recipientResolver: RecipientResolver,
        private readonly timersService: TimersService,
        private readonly clientDirectorySyncService: ClientDirectorySyncService,
        private readonly pdfExtractionProducer: PdfExtractionProducer,
    ) {
        this.logger = this.appLogger.withContext(TenderInfoSheetsService.name);
    }

    async findByTenderId(tenderId: number): Promise<TenderInfoSheetWithRelations | null> {
        const info = await this.db
            .select()
            .from(tenderInformation)
            .where(eq(tenderInformation.tenderId, tenderId))
            .limit(1);

        if (!info.length) {
            return null;
        }

        const [infoSheetData] = info;
        
        // Safe parse for JSON fields stored in text columns
        const parseJsonField = (field: any) => {
            if (!field) return null;
            if (Array.isArray(field)) return field;
            try {
                return JSON.parse(field);
            } catch (e) {
                return [field]; // Fallback to array with single value
            }
        };

        const infoSheet = {
            ...infoSheetData,
            pbgMode: parseJsonField(infoSheetData.pbgMode),
            sdMode: parseJsonField(infoSheetData.sdMode),
        };

        // Fetch related data
        const [clients, technicalDocs, financialDocs] = await Promise.all([
            this.db
                .select()
                .from(tenderClients)
                .where(eq(tenderClients.tenderId, tenderId)),
            this.db
                .select()
                .from(tenderTechnicalDocuments)
                .where(eq(tenderTechnicalDocuments.tenderId, tenderId)),
            this.db
                .select()
                .from(tenderFinancialDocuments)
                .where(eq(tenderFinancialDocuments.tenderId, tenderId)),
        ]);

        // Separate numeric IDs from text names for technical documents
        const technicalDocIds: number[] = [];
        const technicalDocNames: string[] = [];

        technicalDocs.forEach(doc => {
            const parsed = Number(doc.documentName);
            if (!isNaN(parsed) && doc.documentName?.trim() !== '') {
                technicalDocIds.push(parsed);
            } else if (doc.documentName) {
                technicalDocNames.push(doc.documentName);
            }
        });

        // Separate numeric IDs from text names for financial documents
        const financialDocIds: number[] = [];
        const financialDocNames: string[] = [];

        financialDocs.forEach(doc => {
            const parsed = Number(doc.documentName);
            if (!isNaN(parsed) && doc.documentName?.trim() !== '') {
                financialDocIds.push(parsed);
            } else if (doc.documentName) {
                financialDocNames.push(doc.documentName);
            }
        });

        // Fetch actual documents from pqr_documents and finance_documents
        const [pqrDocumentsAll, financeDocumentsAll] = await Promise.all([
            // Fetch PQR documents by ID or by project_name
            technicalDocIds.length > 0 || technicalDocNames.length > 0
                ? this.db
                    .select({
                        id: pqrDocuments.id,
                        projectName: pqrDocuments.projectName,
                        poDocument: pqrDocuments.uploadPo,
                    })
                    .from(pqrDocuments)
                    .where(
                        or(
                            technicalDocIds.length > 0
                                ? inArray(pqrDocuments.id, technicalDocIds)
                                : undefined,
                            technicalDocNames.length > 0
                                ? inArray(pqrDocuments.projectName, technicalDocNames)
                                : undefined
                        )
                    )
                : Promise.resolve([]),

            // Fetch Finance documents by ID or by document_name
            financialDocIds.length > 0 || financialDocNames.length > 0
                ? this.db
                    .select({
                        id: financeDocuments.id,
                        documentName: financeDocuments.documentName,
                        documentPath: financeDocuments.documentPath,
                    })
                    .from(financeDocuments)
                    .where(
                        or(
                            financialDocIds.length > 0
                                ? inArray(financeDocuments.id, financialDocIds)
                                : undefined,
                            financialDocNames.length > 0
                                ? inArray(financeDocuments.documentName, financialDocNames)
                                : undefined
                        )
                    )
                : Promise.resolve([]),
        ]);

        return {
            ...infoSheet,
            clients,
            technicalWorkOrders: pqrDocumentsAll,
            commercialDocuments: financeDocumentsAll,
        };
    }

    async getTenderContacts(tenderId: number) {
        const [tender] = await this.db
            .select({ organisationName: organizations.name })
            .from(tenderInfos)
            .leftJoin(organizations, eq(organizations.id, tenderInfos.organization))
            .where(eq(tenderInfos.id, tenderId))
            .limit(1);

        const clients = await this.db
            .select()
            .from(tenderClients)
            .where(eq(tenderClients.tenderId, tenderId));

        return {
            organisationName: tender?.organisationName || "",
            contacts: clients.map(c => ({
                name: c.clientName || "",
                designation: c.clientDesignation || null,
                phone: c.clientMobile || null,
                email: c.clientEmail || null,
            })),
        };
    }

    async addClient(tenderId: number, payload: { clientName: string; clientDesignation?: string | null; clientMobile?: string | null; clientEmail?: string | null }) {
        const [client] = await this.db
            .insert(tenderClients)
            .values({
                tenderId,
                clientName: payload.clientName,
                clientDesignation: payload.clientDesignation ?? null,
                clientMobile: payload.clientMobile ?? null,
                clientEmail: payload.clientEmail ?? null,
            })
            .returning();

        return {
            id: client.id,
            name: client.clientName || "",
            phone: client.clientMobile || null,
            email: client.clientEmail || null,
        };
    }

    async findByTenderIdWithTender(tenderId: number) {
        const [infoSheet, tender] = await Promise.all([
            this.findByTenderId(tenderId),
            this.tenderInfosService.getReference(tenderId),
        ]);

        return {
            infoSheet,
            tender,
        };
    }

    private validateYesNoFields(payload: TenderInfoSheetPayload): void {
        const yesNoFields = [
            { name: 'processingFeeRequired', value: payload.processingFeeRequired },
            { name: 'tenderFeeRequired', value: payload.tenderFeeRequired },
            { name: 'pbgRequired', value: payload.pbgRequired },
            { name: 'sdRequired', value: payload.sdRequired },
            { name: 'ldRequired', value: payload.ldRequired },
            { name: 'physicalDocsRequired', value: payload.physicalDocsRequired },
            { name: 'reverseAuctionApplicable', value: payload.reverseAuctionApplicable },
            { name: 'oemExperience', value: payload.oemExperience },
            { name: 'clientDetailsPresent', value: payload.clientDetailsPresent },
            { name: 'customerInContact', value: payload.customerInContact },
            { name: 'courierDetailsPresent', value: payload.courierDetailsPresent },
        ];

        const invalidFields: string[] = [];
        for (const field of yesNoFields) {
            if (field.value !== null && field.value !== undefined) {
                const strValue = String(field.value).trim();
                if (strValue.length > 5) {
                    invalidFields.push(`${field.name}="${strValue}" (length: ${strValue.length}, exceeds 5)`);
                } else if (strValue !== 'YES' && strValue !== 'NO') {
                    invalidFields.push(`${field.name}="${strValue}" (must be YES or NO)`);
                }
            }
        }

        // EMD can also be EXEMPT
        if (payload.emdRequired !== null && payload.emdRequired !== undefined) {
            const strValue = String(payload.emdRequired).trim();
            if (strValue.length > 10) {
                invalidFields.push(`emdRequired="${strValue}" (length: ${strValue.length}, exceeds 10)`);
            } else if (strValue !== 'YES' && strValue !== 'NO' && strValue !== 'EXEMPT') {
                invalidFields.push(`emdRequired="${strValue}" (must be YES, NO, or EXEMPT)`);
            }
        }

        // MAF Required - Database column is VARCHAR(30) as per schema
        // Valid values are: YES_GENERAL (11 chars), YES_PROJECT_SPECIFIC (20 chars), NO (2 chars)
        if (payload.mafRequired !== null && payload.mafRequired !== undefined) {
            const strValue = String(payload.mafRequired).trim();
            // Check if value exceeds VARCHAR(30) constraint
            if (strValue.length > 30) {
                invalidFields.push(`mafRequired="${strValue}" (length: ${strValue.length}) exceeds database VARCHAR(30) constraint.`);
            }
            // Validate enum values
            if (strValue !== 'YES_GENERAL' && strValue !== 'YES_PROJECT_SPECIFIC' && strValue !== 'NO') {
                invalidFields.push(`mafRequired="${strValue}" (must be YES_GENERAL, YES_PROJECT_SPECIFIC, or NO)`);
            }
        }

        // workValueType - Database column is VARCHAR(20) as per schema
        if (payload.workValueType !== null && payload.workValueType !== undefined) {
            const strValue = String(payload.workValueType).trim();
            if (strValue.length > 20) {
                invalidFields.push(`workValueType="${strValue}" (length: ${strValue.length}) exceeds database VARCHAR(20) constraint.`);
            }
            // Validate enum values
            if (strValue !== 'WORKS_VALUES' && strValue !== 'CUSTOM') {
                invalidFields.push(`workValueType="${strValue}" (must be WORKS_VALUES or CUSTOM)`);
            }
        }

        if (invalidFields.length > 0) {
            throw new BadRequestException(
                `Invalid field values: ${invalidFields.join(', ')}. Please check the field constraints.`
            );
        }
    }

    async create(
        tenderId: number,
        payload: TenderInfoSheetPayload,
        changedBy: number
    ): Promise<TenderInfoSheetWithRelations> {
        await this.tenderInfosService.validateExists(tenderId);

        // Only validate YES/NO field constraints when recommending
        // When teRecommendation === 'NO', most fields will be null — skip validation
        if (payload.teRecommendation === 'YES') {
            this.validateYesNoFields(payload);
        }

        const existing = await this.findByTenderId(tenderId);
        if (existing) {
            throw new ConflictException(
                `Info sheet already exists for tender ${tenderId}`
            );
        }

        const currentTender = await this.tenderInfosService.findById(tenderId);
        if (!currentTender?.teamMember) {
            throw new BadRequestException(
                'Assign a team member to this tender before filling the info sheet.'
            );
        }
        const prevStatus = currentTender?.status ?? null;
        const newStatus = 2;

        try {
            await this.db.transaction(async (tx) => {
                const filterArray = (
                    arr: string[] | null | undefined
                ): string[] | null => {
                    if (!arr || !Array.isArray(arr) || arr.length === 0)
                        return null;
                    const filtered = arr.filter(
                        (mode) =>
                            mode &&
                            mode !== 'undefined' &&
                            String(mode).trim().length > 0
                    );
                    return filtered.length > 0 ? filtered : null;
                };

                // ── When NO: nullify all YES-branch fields before insert 
                const isRejection = payload.teRecommendation === 'NO';

                const pbgModeValue =
                    !isRejection &&
                    payload.pbgMode &&
                    Array.isArray(payload.pbgMode) &&
                    payload.pbgMode.length > 0
                        ? (() => {
                            const filtered = payload.pbgMode!.filter(
                                (mode) =>
                                    mode &&
                                    mode !== 'undefined' &&
                                    String(mode).trim().length > 0
                            );
                            return filtered.length > 0
                                ? JSON.stringify(filtered)
                                : null;
                        })()
                        : null;

                const sdModeValue =
                    !isRejection &&
                    payload.sdMode &&
                    Array.isArray(payload.sdMode) &&
                    payload.sdMode.length > 0
                        ? (() => {
                            const filtered = payload.sdMode!.filter(
                                (mode) =>
                                    mode &&
                                    mode !== 'undefined' &&
                                    String(mode).trim().length > 0
                            );
                            return filtered.length > 0
                                ? JSON.stringify(filtered)
                                : null;
                        })()
                        : null;

                const processingFeeModesFiltered = isRejection
                    ? null
                    : filterArray(payload.processingFeeModes);
                const tenderFeeModesFiltered = isRejection
                    ? null
                    : filterArray(payload.tenderFeeModes);
                const emdModesFiltered = isRejection
                    ? null
                    : filterArray(payload.emdModes);

                await tx
                    .insert(tenderInformation)
                    .values({
                        tenderId,
                        teRecommendation: payload.teRecommendation,

                        // Rejection fields — always from payload
                        teRejectionReason: payload.teRejectionReason ?? null,
                        teRejectionRemarks: payload.teRejectionRemarks ?? null,
                        teRejectionProof: isRejection
                            ? filterArray(payload.teRejectionProof)
                            : null,

                        // YES-branch fields — null when rejecting
                        tenderValue: isRejection
                            ? null
                            : (payload.tenderValue?.toString() ?? null),
                        oemExperience: isRejection
                            ? null
                            : (payload.oemExperience ?? null),
                        processingFeeRequired: isRejection
                            ? null
                            : (payload.processingFeeRequired
                                ? String(payload.processingFeeRequired).trim()
                                : null),
                        processingFeeAmount: isRejection
                            ? null
                            : (payload.processingFeeAmount?.toString() ?? null),
                        processingFeeMode: processingFeeModesFiltered,
                        tenderFeeRequired: isRejection
                            ? null
                            : (payload.tenderFeeRequired
                                ? String(payload.tenderFeeRequired).trim()
                                : null),
                        tenderFeeAmount: isRejection
                            ? null
                            : (payload.tenderFeeAmount?.toString() ?? null),
                        tenderFeeMode: tenderFeeModesFiltered,
                        emdRequired: isRejection
                            ? null
                            : (payload.emdRequired
                                ? String(payload.emdRequired).trim()
                                : null),
                        emdAmount: isRejection
                            ? null
                            : (payload.emdAmount?.toString() ?? null),
                        emdMode: emdModesFiltered,
                        reverseAuctionApplicable: isRejection
                            ? null
                            : (payload.reverseAuctionApplicable
                                ? String(payload.reverseAuctionApplicable).trim()
                                : null),
                        paymentTermsSupply: isRejection
                            ? null
                            : (payload.paymentTermsSupply ?? null),
                        paymentTermsInstallation: isRejection
                            ? null
                            : (payload.paymentTermsInstallation ?? null),
                        bidValidityDays: isRejection
                            ? null
                            : (payload.bidValidityDays ?? null),
                        commercialEvaluation: isRejection
                            ? null
                            : (payload.commercialEvaluation ?? null),
                        mafRequired: isRejection
                            ? null
                            : (payload.mafRequired
                                ? String(payload.mafRequired).trim()
                                : null),
                        deliveryTimeSupply: isRejection
                            ? null
                            : (payload.deliveryTimeSupply ?? null),
                        deliveryTimeInstallationInclusive: isRejection
                            ? false
                            : (payload.deliveryTimeInstallationInclusive ?? false),
                        deliveryTimeInstallationDays: isRejection
                            ? null
                            : (payload.deliveryTimeInstallationDays ?? null),
                        pbgRequired: isRejection
                            ? null
                            : (payload.pbgRequired
                                ? String(payload.pbgRequired).trim()
                                : null),
                        pbgMode: pbgModeValue,
                        pbgPercentage: isRejection
                            ? null
                            : (payload.pbgPercentage?.toString() ?? null),
                        pbgDurationMonths: isRejection
                            ? null
                            : (payload.pbgDurationMonths ?? null),
                        sdRequired: isRejection
                            ? null
                            : (payload.sdRequired
                                ? String(payload.sdRequired).trim()
                                : null),
                        sdMode: sdModeValue,
                        sdPercentage: isRejection
                            ? null
                            : (payload.sdPercentage?.toString() ?? null),
                        sdDurationMonths: isRejection
                            ? null
                            : (payload.sdDurationMonths ?? null),
                        ldRequired: isRejection
                            ? null
                            : (payload.ldRequired
                                ? String(payload.ldRequired).trim()
                                : null),
                        ldPercentagePerWeek: isRejection
                            ? null
                            : (payload.ldPercentagePerWeek?.toString() ?? null),
                        maxLdPercentage: isRejection
                            ? null
                            : (payload.maxLdPercentage?.toString() ?? null),
                        physicalDocsRequired: isRejection
                            ? null
                            : (payload.physicalDocsRequired
                                ? String(payload.physicalDocsRequired).trim()
                                : 'NO'),
                        physicalDocsDeadline: isRejection
                            ? null
                            : (payload.physicalDocsDeadline ?? null),
                        physicalDocType: isRejection
                            ? null
                            : (payload.physicalDocType ?? null),
                        preBidMeeting: isRejection
                            ? null
                            : (payload.preBidMeeting ?? null),
                        siteVisit: isRejection
                            ? null
                            : (payload.siteVisit ?? null),
                        sampleSubmission: isRejection
                            ? null
                            : (payload.sampleSubmission ?? null),
                        techEligibilityAge: isRejection
                            ? null
                            : (payload.techEligibilityAge ?? null),
                        workValueType: isRejection
                            ? null
                            : (payload.workValueType ?? null),
                        orderValue1: isRejection
                            ? null
                            : (payload.orderValue1?.toString() ?? null),
                        orderValue2: isRejection
                            ? null
                            : (payload.orderValue2?.toString() ?? null),
                        orderValue3: isRejection
                            ? null
                            : (payload.orderValue3?.toString() ?? null),
                        customEligibilityCriteria: isRejection
                            ? null
                            : (payload.customEligibilityCriteria ?? null),
                        avgAnnualTurnoverType: isRejection
                            ? null
                            : (payload.avgAnnualTurnoverType ?? null),
                        avgAnnualTurnoverValue: isRejection
                            ? null
                            : (payload.avgAnnualTurnoverValue?.toString() ?? null),
                        workingCapitalType: isRejection
                            ? null
                            : (payload.workingCapitalType ?? null),
                        workingCapitalValue: isRejection
                            ? null
                            : (payload.workingCapitalValue?.toString() ?? null),
                        solvencyCertificateType: isRejection
                            ? null
                            : (payload.solvencyCertificateType ?? null),
                        solvencyCertificateValue: isRejection
                            ? null
                            : (payload.solvencyCertificateValue?.toString() ??
                                null),
                        netWorthType: isRejection
                            ? null
                            : (payload.netWorthType ?? null),
                        netWorthValue: isRejection
                            ? null
                            : (payload.netWorthValue?.toString() ?? null),
                        courierAddress: isRejection
                            ? null
                            : (payload.courierAddress ?? null),
                        courierName: isRejection
                            ? null
                            : (payload.courierName ?? null),
                        courierPhone: isRejection
                            ? null
                            : (payload.courierPhone ?? null),
                        courierAddressLine1: isRejection
                            ? null
                            : (payload.courierAddressLine1 ?? null),
                        courierAddressLine2: isRejection
                            ? null
                            : (payload.courierAddressLine2 ?? null),
                        courierCity: isRejection
                            ? null
                            : (payload.courierCity ?? null),
                        courierState: isRejection
                            ? null
                            : (payload.courierState ?? null),
                        courierPincode: isRejection
                            ? null
                            : (payload.courierPincode ?? null),

                        clientDetailsPresent: isRejection
                            ? null
                            : (payload.clientDetailsPresent ?? null),
                        customerInContact: isRejection
                            ? null
                            : (payload.customerInContact ?? null),
                        courierDetailsPresent: isRejection
                            ? null
                            : (payload.courierDetailsPresent ?? null),

                        teFinalRemark: isRejection
                            ? null
                            : (payload.teFinalRemark ?? null),
                    })
                    .returning();

                // Clients only relevant when recommending
                const clients = isRejection ? [] : (payload.clients ?? []);
                if (clients.length > 0) {
                    await tx.insert(tenderClients).values(
                        clients.map((client) => ({
                            tenderId,
                            clientName: client.clientName,
                            clientDesignation: client.clientDesignation ?? null,
                            clientMobile: client.clientMobile ?? null,
                            clientEmail: client.clientEmail ?? null,
                        }))
                    );

                    // Sync to client directory
                    await this.clientDirectorySyncService.syncToClientDirectory(
                        clients.map((c) => ({
                            name: c.clientName ?? '',
                            email: c.clientEmail,
                            phone: c.clientMobile,
                            org: null,
                        })),
                    );
                }

                // Technical & financial documents only relevant when recommending
                if (!isRejection) {
                    const technicalDocs = payload.technicalWorkOrders ?? [];
                    if (technicalDocs.length > 0) {
                        await tx.insert(tenderTechnicalDocuments).values(
                            technicalDocs.map((docName) => ({
                                tenderId,
                                documentName: docName,
                            }))
                        );
                    }

                    const financialDocs = payload.commercialDocuments ?? [];
                    if (financialDocs.length > 0) {
                        await tx.insert(tenderFinancialDocuments).values(
                            financialDocs.map((docName) => ({
                                tenderId,
                                documentName: docName,
                            }))
                        );
                    }
                }

                await tx
                    .update(tenderInfos)
                    .set({ status: newStatus, updatedAt: new Date() })
                    .where(eq(tenderInfos.id, tenderId));

                await this.tenderStatusHistoryService.trackStatusChange(
                    tenderId,
                    newStatus,
                    changedBy,
                    prevStatus,
                    isRejection
                        ? 'Tender info sheet filled (not recommended)'
                        : 'Tender info sheet filled',
                    tx
                );
            });

            const result = (await this.findByTenderId(
                tenderId
            )) as TenderInfoSheetWithRelations;

            // Timer transition (unchanged)
            try {
                this.logger.log(
                    `Transitioning timers for tender ${tenderId}`
                );
                try {
                    await this.timersService.stopTimer({
                        entityType: 'TENDER',
                        entityId: tenderId,
                        stage: 'tender_info_sheet',
                        userId: changedBy,
                        reason: 'Tender info sheet completed',
                    });
                } catch (error) {
                    if (error instanceof ConflictException) {
                        this.logger.warn(`Timer conflict for tender_info_sheet for tender ${tenderId} — skipping`);
                    } else {
                        this.logger.warn(
                            `Failed to stop tender_info_sheet timer for tender ${tenderId}:`,
                            error
                        );
                    }
                }
                try {
                    const tenderForTimer = await this.tenderInfosService.findById(tenderId);
                    await this.timersService.startTimer({
                        entityType: 'TENDER',
                        entityId: tenderId,
                        stage: 'tender_approval',
                        userId: changedBy,
                        assignedUserId: tenderForTimer?.teamMember ?? changedBy,
                        timerConfig: {
                            type: 'FIXED_DURATION',
                            durationHours: 24,
                        },
                    });
                } catch (error) {
                    if (error instanceof ConflictException) {
                        this.logger.warn(`Timer already running for tender_approval for tender ${tenderId} — skipping`);
                    } else {
                        this.logger.warn(
                            `Failed to start tender_approval timer for tender ${tenderId}:`,
                            error
                        );
                    }
                }
            } catch (error) {
                this.logger.error(
                    `Failed to transition timers for tender ${tenderId}:`,
                    error
                );
            }

            try {
                await this.sendInfoSheetFilledEmail(tenderId, result, changedBy);
            } catch (emailError) {
                this.logger.error(`[InfoSheet] Non-fatal email sending failure for tender ${tenderId}:`, emailError);
            }

            return result;
        } catch (error: any) {
            this._handleDbError(error, payload);
        }
    }

    async update(
        tenderId: number,
        payload: TenderInfoSheetPayload,
        changedBy: number
    ): Promise<TenderInfoSheetWithRelations> {
        await this.tenderInfosService.validateExists(tenderId);

        // Only validate YES/NO constraints when recommending
        if (payload.teRecommendation === 'YES') {
            this.validateYesNoFields(payload);
        }

        const existing = await this.findByTenderId(tenderId);
        if (!existing) {
            throw new NotFoundException(
                `Info sheet not found for tender ${tenderId}`
            );
        }

        const tender = await this.tenderInfosService.findById(tenderId);
        if (!tender?.teamMember) {
            throw new BadRequestException(
                'Assign a team member to this tender before filling the info sheet.'
            );
        }
        const isApproved = tender?.tlStatus === 1 || tender?.tlStatus === 2;

        try {
            await this.db.transaction(async (tx) => {
                const filterArray = (
                    arr: string[] | null | undefined
                ): string[] | null => {
                    if (!arr || !Array.isArray(arr) || arr.length === 0)
                        return null;
                    const filtered = arr.filter(
                        (mode) =>
                            mode &&
                            mode !== 'undefined' &&
                            String(mode).trim().length > 0
                    );
                    return filtered.length > 0 ? filtered : null;
                };

                const isRejection = payload.teRecommendation === 'NO';

                const pbgModeValue =
                    !isRejection &&
                    payload.pbgMode &&
                    Array.isArray(payload.pbgMode) &&
                    payload.pbgMode.length > 0
                        ? (() => {
                            const filtered = payload.pbgMode!.filter(
                                (mode) =>
                                    mode &&
                                    mode !== 'undefined' &&
                                    String(mode).trim().length > 0
                            );
                            return filtered.length > 0
                                ? JSON.stringify(filtered)
                                : null;
                        })()
                        : null;

                const sdModeValue =
                    !isRejection &&
                    payload.sdMode &&
                    Array.isArray(payload.sdMode) &&
                    payload.sdMode.length > 0
                        ? (() => {
                            const filtered = payload.sdMode!.filter(
                                (mode) =>
                                    mode &&
                                    mode !== 'undefined' &&
                                    String(mode).trim().length > 0
                            );
                            return filtered.length > 0
                                ? JSON.stringify(filtered)
                                : null;
                        })()
                        : null;

                const processingFeeModesFiltered = isRejection
                    ? null
                    : filterArray(payload.processingFeeModes);
                const tenderFeeModesFiltered = isRejection
                    ? null
                    : filterArray(payload.tenderFeeModes);
                const emdModesFiltered = isRejection
                    ? null
                    : filterArray(payload.emdModes);

                await tx
                    .update(tenderInformation)
                    .set({
                        teRecommendation: payload.teRecommendation,
                        teRejectionReason: payload.teRejectionReason ?? null,
                        teRejectionRemarks: payload.teRejectionRemarks ?? null,
                        teRejectionProof: isRejection
                            ? filterArray(payload.teRejectionProof)
                            : null,

                        tenderValue: isRejection
                            ? null
                            : (payload.tenderValue?.toString() ?? null),
                        oemExperience: isRejection
                            ? null
                            : (payload.oemExperience ?? null),
                        processingFeeRequired: isRejection
                            ? null
                            : (payload.processingFeeRequired
                                ? String(
                                        payload.processingFeeRequired
                                    ).trim()
                                : null),
                        processingFeeAmount: isRejection
                            ? null
                            : (payload.processingFeeAmount?.toString() ??
                                null),
                        processingFeeMode: processingFeeModesFiltered,
                        tenderFeeRequired: isRejection
                            ? null
                            : (payload.tenderFeeRequired
                                ? String(payload.tenderFeeRequired).trim()
                                : null),
                        tenderFeeAmount: isRejection
                            ? null
                            : (payload.tenderFeeAmount?.toString() ?? null),
                        tenderFeeMode: tenderFeeModesFiltered,
                        emdRequired: isRejection
                            ? null
                            : (payload.emdRequired
                                ? String(payload.emdRequired).trim()
                                : null),
                        emdAmount: isRejection
                            ? null
                            : (payload.emdAmount?.toString() ?? null),
                        emdMode: emdModesFiltered,
                        reverseAuctionApplicable: isRejection
                            ? null
                            : (payload.reverseAuctionApplicable
                                ? String(
                                        payload.reverseAuctionApplicable
                                    ).trim()
                                : null),
                        paymentTermsSupply: isRejection
                            ? null
                            : (payload.paymentTermsSupply ?? null),
                        paymentTermsInstallation: isRejection
                            ? null
                            : (payload.paymentTermsInstallation ?? null),
                        bidValidityDays: isRejection
                            ? null
                            : (payload.bidValidityDays ?? null),
                        commercialEvaluation: isRejection
                            ? null
                            : (payload.commercialEvaluation ?? null),
                        mafRequired: isRejection
                            ? null
                            : (payload.mafRequired
                                ? String(payload.mafRequired).trim()
                                : null),
                        deliveryTimeSupply: isRejection
                            ? null
                            : (payload.deliveryTimeSupply ?? null),
                        deliveryTimeInstallationInclusive: isRejection
                            ? false
                            : (payload.deliveryTimeInstallationInclusive ??
                                false),
                        deliveryTimeInstallationDays: isRejection
                            ? null
                            : (payload.deliveryTimeInstallationDays ?? null),
                        pbgRequired: isRejection
                            ? null
                            : (payload.pbgRequired
                                ? String(payload.pbgRequired).trim()
                                : null),
                        pbgMode: pbgModeValue,
                        pbgPercentage: isRejection
                            ? null
                            : (payload.pbgPercentage?.toString() ?? null),
                        pbgDurationMonths: isRejection
                            ? null
                            : (payload.pbgDurationMonths ?? null),
                        sdRequired: isRejection
                            ? null
                            : (payload.sdRequired
                                ? String(payload.sdRequired).trim()
                                : null),
                        sdMode: sdModeValue,
                        sdPercentage: isRejection
                            ? null
                            : (payload.sdPercentage?.toString() ?? null),
                        sdDurationMonths: isRejection
                            ? null
                            : (payload.sdDurationMonths ?? null),
                        ldRequired: isRejection
                            ? null
                            : (payload.ldRequired
                                ? String(payload.ldRequired).trim()
                                : null),
                        ldPercentagePerWeek: isRejection
                            ? null
                            : (payload.ldPercentagePerWeek?.toString() ??
                                null),
                        maxLdPercentage: isRejection
                            ? null
                            : (payload.maxLdPercentage?.toString() ?? null),
                        physicalDocsRequired: isRejection
                            ? null
                            : (payload.physicalDocsRequired
                                ? String(
                                        payload.physicalDocsRequired
                                    ).trim()
                                : null),
                        physicalDocsDeadline: isRejection
                            ? null
                            : (payload.physicalDocsDeadline ?? null),
                        physicalDocType: isRejection
                            ? null
                            : (payload.physicalDocType ?? null),
                        preBidMeeting: isRejection
                            ? null
                            : (payload.preBidMeeting ?? null),
                        siteVisit: isRejection
                            ? null
                            : (payload.siteVisit ?? null),
                        sampleSubmission: isRejection
                            ? null
                            : (payload.sampleSubmission ?? null),
                        techEligibilityAge: isRejection
                            ? null
                            : (payload.techEligibilityAge ?? null),
                        workValueType: isRejection
                            ? null
                            : (payload.workValueType ?? null),
                        orderValue1: isRejection
                            ? null
                            : (payload.orderValue1?.toString() ?? null),
                        orderValue2: isRejection
                            ? null
                            : (payload.orderValue2?.toString() ?? null),
                        orderValue3: isRejection
                            ? null
                            : (payload.orderValue3?.toString() ?? null),
                        customEligibilityCriteria: isRejection
                            ? null
                            : (payload.customEligibilityCriteria ?? null),
                        avgAnnualTurnoverType: isRejection
                            ? null
                            : (payload.avgAnnualTurnoverType ?? null),
                        avgAnnualTurnoverValue: isRejection
                            ? null
                            : (payload.avgAnnualTurnoverValue?.toString() ??
                                null),
                        workingCapitalType: isRejection
                            ? null
                            : (payload.workingCapitalType ?? null),
                        workingCapitalValue: isRejection
                            ? null
                            : (payload.workingCapitalValue?.toString() ??
                                null),
                        solvencyCertificateType: isRejection
                            ? null
                            : (payload.solvencyCertificateType ?? null),
                        solvencyCertificateValue: isRejection
                            ? null
                            : (payload.solvencyCertificateValue?.toString() ??
                                null),
                        netWorthType: isRejection
                            ? null
                            : (payload.netWorthType ?? null),
                        netWorthValue: isRejection
                            ? null
                            : (payload.netWorthValue?.toString() ?? null),
                        courierAddress: isRejection
                            ? null
                            : (payload.courierAddress ?? null),
                        courierName: isRejection
                            ? null
                            : (payload.courierName ?? null),
                        courierPhone: isRejection
                            ? null
                            : (payload.courierPhone ?? null),
                        courierAddressLine1: isRejection
                            ? null
                            : (payload.courierAddressLine1 ?? null),
                        courierAddressLine2: isRejection
                            ? null
                            : (payload.courierAddressLine2 ?? null),
                        courierCity: isRejection
                            ? null
                            : (payload.courierCity ?? null),
                        courierState: isRejection
                            ? null
                            : (payload.courierState ?? null),
                        courierPincode: isRejection
                            ? null
                            : (payload.courierPincode ?? null),

                        clientDetailsPresent: isRejection
                            ? null
                            : (payload.clientDetailsPresent ?? null),
                        customerInContact: isRejection
                            ? null
                            : (payload.customerInContact ?? null),
                        courierDetailsPresent: isRejection
                            ? null
                            : (payload.courierDetailsPresent ?? null),

                        teFinalRemark: isRejection
                            ? null
                            : (payload.teFinalRemark ?? null),
                        updatedAt: new Date(),
                    })
                    .where(eq(tenderInformation.tenderId, tenderId));

                // Sync financial values to the tender when the info sheet is edited after approval/rejection
                if (!isRejection && isApproved) {
                    await tx
                        .update(tenderInfos)
                        .set({
                            gstValues: payload.tenderValue != null ? payload.tenderValue.toString() : '0',
                            tenderFees: payload.tenderFeeAmount != null ? payload.tenderFeeAmount.toString() : '0',
                            emd: payload.emdAmount != null ? payload.emdAmount.toString() : '0',
                            updatedAt: new Date(),
                        })
                        .where(eq(tenderInfos.id, tenderId));
                }

                // Delete existing related records (always, to clear stale data)
                await Promise.all([
                    tx
                        .delete(tenderClients)
                        .where(eq(tenderClients.tenderId, tenderId)),
                    tx
                        .delete(tenderTechnicalDocuments)
                        .where(
                            eq(tenderTechnicalDocuments.tenderId, tenderId)
                        ),
                    tx
                        .delete(tenderFinancialDocuments)
                        .where(
                            eq(tenderFinancialDocuments.tenderId, tenderId)
                        ),
                ]);

                // Re-insert related records only when recommending
                if (!isRejection) {
                    const clients = payload.clients ?? [];
                    if (clients.length > 0) {
                        await tx.insert(tenderClients).values(
                            clients.map((client) => ({
                                tenderId,
                                clientName: client.clientName,
                                clientDesignation:
                                    client.clientDesignation ?? null,
                                clientMobile: client.clientMobile ?? null,
                                clientEmail: client.clientEmail ?? null,
                            }))
                        );

                        // Sync to client directory
                        await this.clientDirectorySyncService.syncToClientDirectory(
                            clients.map((c) => ({
                                name: c.clientName ?? '',
                                email: c.clientEmail,
                                phone: c.clientMobile,
                                org: null,
                            })),
                        );
                    }

                    const technicalDocs = payload.technicalWorkOrders ?? [];
                    if (technicalDocs.length > 0) {
                        await tx.insert(tenderTechnicalDocuments).values(
                            technicalDocs.map((docName) => ({
                                tenderId,
                                documentName: docName,
                            }))
                        );
                    }

                    const financialDocs = payload.commercialDocuments ?? [];
                    if (financialDocs.length > 0) {
                        await tx.insert(tenderFinancialDocuments).values(
                            financialDocs.map((docName) => ({
                                tenderId,
                                documentName: docName,
                            }))
                        );
                    }
                }
            });

            const result = (await this.findByTenderId(
                tenderId
            )) as TenderInfoSheetWithRelations;

            const prevStatus = tender?.status ?? null;
            // A re-fill should be treated as completing an incomplete sheet if the
            // tender status is 29 or the TL still has it flagged incomplete (3).
            const wasIncomplete = prevStatus === 29 || tender?.tlStatus === 3;
            let newStatus = prevStatus ?? 2;

            if (wasIncomplete) {
                newStatus = 2;
                await this.db
                    .update(tenderInfos)
                    .set({ status: newStatus, tlStatus: 0, updatedAt: new Date() })
                    .where(eq(tenderInfos.id, tenderId));
            }

            const isRejection = payload.teRecommendation === 'NO';

            await this.tenderStatusHistoryService.trackStatusChange(
                tenderId,
                newStatus,
                changedBy,
                prevStatus,
                wasIncomplete
                    ? isRejection
                        ? 'Tender info sheet re-filled (not recommended)'
                        : 'Tender info sheet re-filled (was incomplete)'
                    : isRejection
                        ? 'Tender info sheet updated (not recommended)'
                        : 'Tender info sheet updated',
            );

            // Timer transition: stop any active info-sheet timer whenever the sheet is
            // saved (idempotent), and when completing an incomplete sheet, resume the
            // TL approval timer with its remaining time.
            try {
                const activeInfoSheetTimer = await this.timersService.getTimer(
                    'TENDER',
                    tenderId,
                    'tender_info_sheet'
                );

                if (
                    activeInfoSheetTimer &&
                    ['running', 'paused'].includes(activeInfoSheetTimer.status)
                ) {
                    try {
                        await this.timersService.stopTimer({
                            entityType: 'TENDER',
                            entityId: tenderId,
                            stage: 'tender_info_sheet',
                            userId: changedBy,
                            reason: 'Tender info sheet completed (re-filled)',
                        });
                    } catch (error) {
                        if (error instanceof ConflictException) {
                            this.logger.warn(`Timer conflict for tender_info_sheet for tender ${tenderId} — skipping`);
                        } else {
                            this.logger.warn(
                                `Failed to stop tender_info_sheet timer for tender ${tenderId}:`,
                                error
                            );
                        }
                    }
                }

                if (wasIncomplete) {
                    try {
                        const prevApprovalTimer = await this.timersService.getTimer(
                            'TENDER',
                            tenderId,
                            'tender_approval'
                        );
                        const resumeMs = prevApprovalTimer?.remainingTimeMs ?? 0;
                        const tenderForTimer = await this.tenderInfosService.findById(tenderId);

                        await this.timersService.startTimer({
                            entityType: 'TENDER',
                            entityId: tenderId,
                            stage: 'tender_approval',
                            userId: changedBy,
                            assignedUserId: tenderForTimer?.teamMember ?? changedBy,
                            allocatedTimeMs: resumeMs,
                        });
                    } catch (error) {
                        if (error instanceof ConflictException) {
                            this.logger.warn(`Timer conflict for tender_approval for tender ${tenderId} — skipping`);
                        } else {
                            this.logger.warn(
                                `Failed to start tender_approval timer for tender ${tenderId}:`,
                                error
                            );
                        }
                    }
                }
            } catch (error) {
                this.logger.error(
                    `Failed to transition timers for tender ${tenderId}:`,
                    error
                );
            }

            try {
                await this.sendInfoSheetFilledEmail(tenderId, result, changedBy);
            } catch (emailError) {
                this.logger.error(`[InfoSheet] Non-fatal email sending failure for tender ${tenderId}:`, emailError);
            }

            return result;
        } catch (error: any) {
            this._handleDbError(error, payload);
        }
    }

    private async sendEmail(
        eventType: string,
        tenderId: number,
        fromUserId: number,
        subject: string,
        template: string,
        data: Record<string, any>,
        recipients: { to?: RecipientSource[]; cc?: RecipientSource[] },
        attachments?: { files: string[]; baseDir?: string }
    ) {
        try {
            await this.emailService.sendTenderEmail({
                tenderId,
                eventType,
                fromUserId,
                to: recipients.to || [],
                cc: recipients.cc,
                subject,
                template,
                data,
                attachments,
            });
        } catch (error) {
            this.logger.error(`Failed to send email for tender ${tenderId}: ${error instanceof Error ? error.message : String(error)}`);
            // Don't throw - email failure shouldn't break main operation
        }
    }

    private async sendInfoSheetFilledEmail(
        tenderId: number,
        infoSheet: TenderInfoSheetWithRelations,
        changedBy: number
    ) {
        const tender = await this.tenderInfosService.findById(tenderId);
        if (!tender || !tender.teamMember) return;

        const assignee = await this.recipientResolver.getUserById(
            tender.teamMember
        );
        if (!assignee) return;

        const [websiteData, orgData] = await Promise.all([
            tender.website
                ? this.db
                    .select({ name: websites.name, url: websites.url })
                    .from(websites)
                    .where(eq(websites.id, tender.website))
                    .limit(1)
                : Promise.resolve([]),
            tender.organization
                ? this.db
                    .select({
                        name: organizations.name,
                        shortName: organizations.acronym,
                    })
                    .from(organizations)
                    .where(eq(organizations.id, tender.organization))
                    .limit(1)
                : Promise.resolve([]),
        ]);

        const websiteName =
            websiteData[0]?.name || websiteData[0]?.url || 'Not specified';
        const organizationName =
            orgData[0]?.name || orgData[0]?.shortName || 'Not specified';

        const dueDate = tender.dueDate
            ? new Date(tender.dueDate).toLocaleString('en-IN', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
            })
            : 'Not specified';

        // ── Helpers 

        const formatArray = (
            arr: string[] | null | undefined
        ): string => {
            if (!arr || arr.length === 0) return 'Not specified';
            return arr.join(', ');
        };

        const formatPhysicalDocsDeadline = (
            deadline: Date | string | null | undefined
        ): string => {
            if (!deadline) return 'N/A';
            const date =
                deadline instanceof Date ? deadline : new Date(deadline);
            return isNaN(date.getTime())
                ? 'N/A'
                : date.toLocaleString('en-IN', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                });
        };

        const parseModeField = (val: unknown): string[] | null => {
            if (!val) return null;
            if (Array.isArray(val)) return val.length > 0 ? val : null;
            try {
                const parsed = JSON.parse(String(val));
                return Array.isArray(parsed) && parsed.length > 0
                    ? parsed
                    : [String(val)];
            } catch {
                return [String(val)];
            }
        };

        const formatLabel = (val: string | null | undefined): string => {
            if (!val) return 'Not specified';
            return val
                .replaceAll('_', ' ')
                .toLowerCase()
                .split(' ')
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                .join(' ');
        };

        // ── Tender documents 

        const tenderDocsList = resolveTenderDocumentPaths(tender.documents);

        // ── Resolve rejection reason 

        let rejectionReasonLabel = 'N/A';
        if (infoSheet.teRecommendation === 'NO') {
            if (infoSheet.teRejectionReason) {
                const statusResult = await this.db
                    .select({ name: statuses.name })
                    .from(statuses)
                    .where(eq(statuses.id, infoSheet.teRejectionReason))
                    .limit(1);
                rejectionReasonLabel = statusResult[0]?.name || String(infoSheet.teRejectionReason);
            } else if (infoSheet.teRejectionRemarks) {
                rejectionReasonLabel = infoSheet.teRejectionRemarks;
            }
        }

        // ── Build email data 

        const isRecommended = infoSheet.teRecommendation === 'YES';

        const emailData = {
            // ── Common ─
            organization: organizationName,
            tender_name: tender.tenderName,
            tender_no: tender.tenderNo,
            website: websiteName,
            dueDate,
            is_recommended: isRecommended,
            recommendation_by_te: isRecommended ? 'Yes' : 'No',

            // ── NO branch ─
            recommendation_reason: rejectionReasonLabel,
            rejection_remarks: infoSheet.teRejectionRemarks || '',

            // ── Processing Fee ─
            processing_fee_required:
                infoSheet.processingFeeRequired || 'No',
            processing_fee_required_bool:
                String(infoSheet.processingFeeRequired).toUpperCase() === 'YES',
            processing_fee_amount: formatCurrency(
                infoSheet.processingFeeAmount
            ),
            processing_fee_modes: formatArray(
                parseModeField(infoSheet.processingFeeMode)
            ),

            // ── Tender Fee 
            tender_fee_required: infoSheet.tenderFeeRequired || 'No',
            tender_fee_required_bool:
                String(infoSheet.tenderFeeRequired).toUpperCase() === 'YES',
            tender_fees: formatCurrency(infoSheet.tenderFeeAmount),
            tender_fees_in_form_of: formatArray(
                parseModeField(infoSheet.tenderFeeMode)
            ),

            // ── EMD 
            emd_required: infoSheet.emdRequired || 'No',
            emd_required_bool:
                String(infoSheet.emdRequired).toUpperCase() === 'YES' ||
                String(infoSheet.emdRequired).toUpperCase() === 'EXEMPT',
            emd: formatCurrency(infoSheet.emdAmount),
            emd_in_form_of: formatArray(
                parseModeField(infoSheet.emdMode)
            ),

            // ── Tender Value / OEM 
            tender_value: formatCurrency(infoSheet.tenderValue),
            oem_experience: infoSheet.oemExperience || 'Not specified',

            // ── Bid / Commercial 
            bid_validity:
                infoSheet.bidValidityDays != null
                    ? `${infoSheet.bidValidityDays} Days`
                    : 'Not specified',
            commercial_evaluation: formatLabel(
                infoSheet.commercialEvaluation
            ),
            ra_applicable:
                infoSheet.reverseAuctionApplicable || 'No',
            maf_required: formatLabel(infoSheet.mafRequired),

            // ── Delivery 
            delivery_time: infoSheet.deliveryTimeSupply
                ? `${infoSheet.deliveryTimeSupply} Days`
                : 'Not specified',
            delivery_time_ic_inclusive:
                infoSheet.deliveryTimeInstallationInclusive ? 'Yes' : 'No',
            delivery_time_ic_inclusive_bool:
                !!infoSheet.deliveryTimeInstallationInclusive,
            delivery_time_ic: infoSheet.deliveryTimeInstallationDays
                ? `${infoSheet.deliveryTimeInstallationDays} Days`
                : 'Not specified',

            // ── PBG 
            pbg_required: infoSheet.pbgRequired || 'No',
            pbg_required_bool: infoSheet.pbgRequired === 'YES',
            pbg_form: formatArray(parseModeField(infoSheet.pbgMode)),
            pbg_percentage: infoSheet.pbgPercentage
                ? `${infoSheet.pbgPercentage}%`
                : 'Not specified',
            pbg_duration: infoSheet.pbgDurationMonths
                ? `${infoSheet.pbgDurationMonths} Months`
                : 'Not specified',

            // ── Payment Terms 
            payment_terms:
                infoSheet.paymentTermsSupply != null
                    ? `${infoSheet.paymentTermsSupply}%`
                    : 'Not specified',
            payment_terms_ic:
                infoSheet.paymentTermsInstallation != null
                    ? `${infoSheet.paymentTermsInstallation}%`
                    : 'Not specified',

            // ── SD 
            sd_required: infoSheet.sdRequired || 'No',
            sd_required_bool: infoSheet.sdRequired === 'YES',
            sd_form: formatArray(parseModeField(infoSheet.sdMode)),
            sd_percentage: infoSheet.sdPercentage
                ? `${infoSheet.sdPercentage}%`
                : 'Not specified',
            sd_duration: infoSheet.sdDurationMonths
                ? `${infoSheet.sdDurationMonths} Months`
                : 'Not specified',

            // ── LD 
            ld_required: infoSheet.ldRequired || 'No',
            ld_percentage: infoSheet.ldPercentagePerWeek
                ? `${infoSheet.ldPercentagePerWeek}%`
                : 'Not specified',
            max_ld: infoSheet.maxLdPercentage
                ? `${infoSheet.maxLdPercentage}%`
                : 'Not specified',

            // ── Physical Docs 
            phydocs_submission_required:
                infoSheet.physicalDocsRequired || 'No',
            phydocs_required_bool:
                infoSheet.physicalDocsRequired === 'YES',
            phydocs_doc_type: formatLabel(infoSheet.physicalDocType),
            phydocs_submission_deadline: formatPhysicalDocsDeadline(
                infoSheet.physicalDocsDeadline
            ),

            // ── Eligibility 
            eligibility_criterion: infoSheet.techEligibilityAge
                ? `${infoSheet.techEligibilityAge} Years`
                : 'Not specified',
            work_value_type: formatLabel(infoSheet.workValueType),
            custom_eligibility_criteria:
                infoSheet.customEligibilityCriteria || null,
            work_value1: formatCurrency(infoSheet.orderValue1),
            work_value2: formatCurrency(infoSheet.orderValue2),
            work_value3: formatCurrency(infoSheet.orderValue3),

            // ── Financial Criteria 
            aat_display: formatLabel(infoSheet.avgAnnualTurnoverType),
            aat_amt: formatCurrency(infoSheet.avgAnnualTurnoverValue),
            wc_display: formatLabel(infoSheet.workingCapitalType),
            wc_amt: formatCurrency(infoSheet.workingCapitalValue),
            nw_display: formatLabel(infoSheet.netWorthType),
            nw_amt: formatCurrency(infoSheet.netWorthValue),
            sc_display: formatLabel(infoSheet.solvencyCertificateType),
            sc_amt: formatCurrency(infoSheet.solvencyCertificateValue),

            // ── Documents ─
            te_docs: infoSheet.technicalWorkOrders.map(
                (doc) => ({
                    name: doc.projectName || `Document ${doc.id}`,
                    path: doc.poDocument?.[0] || null,
                    url: doc.poDocument?.[0]
                        ? `${this.configService.get<string>('app.apiUrl') || ''}/files/serve/${doc.poDocument[0]}`
                        : null
                })
            ),
            ce_docs: infoSheet.commercialDocuments.map(
                (doc) => ({
                    name: doc.documentName || `Document ${doc.id}`,
                    path: doc.documentPath?.[0] || null,
                    url: doc.documentPath?.[0]
                        ? `${this.configService.get<string>('app.apiUrl') || ''}/files/serve/${doc.documentPath[0]}`
                        : null
                })
            ),
            tender_docs: tenderDocsList,
            tender_docs_urls: tenderDocsList.map(
                (file) => buildFileServeUrl(this.configService.get<string>('app.apiUrl') || '', file)
            ),

            // ── Rejection Proofs ─
            rejection_proofs: (infoSheet.teRejectionProof ?? []).map((path) => ({
                path,
                url: `${this.configService.get<string>('app.apiUrl') || ''}/files/serve/${path}`
            })),

            // ── File Base URL for email links ─
            fileBaseUrl: this.configService.get<string>('app.apiUrl') || '',

            // ── Clients 
            clients: infoSheet.clients.map((client) => ({
                client_name: client.clientName || '',
                client_designation: client.clientDesignation || '',
                client_email: client.clientEmail || '',
                client_mobile: client.clientMobile || '',
            })),

            // ── Courier 
            courier_address: infoSheet.courierAddress || null,
            courier_address_line_1: infoSheet.courierAddressLine1 || '',
            courier_address_line_2: infoSheet.courierAddressLine2 || '',
            courier_name: infoSheet.courierName || 'Not specified',
            courier_phone: infoSheet.courierPhone || 'Not specified',
            courier_city: infoSheet.courierCity || 'Not specified',
            courier_state: infoSheet.courierState || 'Not specified',
            courier_pincode: infoSheet.courierPincode || 'Not specified',

            // ── Remarks 
            te_final_remark: infoSheet.teFinalRemark || null,

            // ── Link / Assignee 
            link: `${this.configService.get<string>('app.publicAppUrl')}/tendering/tender-approvals/${tenderId}/approval`,
            assignee: assignee.name,
        };
        
        await this.sendEmail(
            'info-sheet.filled',
            tenderId,
            changedBy,
            `Tender Info - ${tender.tenderName}`,
            'tender-info-sheet-filled',
            emailData,
            {
                // to: [{ type: 'emails', emails: ['gyan@volksenergie.in']}],
                to: [{ type: 'role', role: 'Team Leader', teamId: tender.team }],
                cc: [
                    { type: 'role', role: 'Admin', teamId: tender.team },
                    { type: 'role', role: 'Coordinator', teamId: tender.team },
                ],
            }
        );
    }

    /**
     * Centralised DB error handler — eliminates duplication between
     * create() and update().  Always throws, so callers don't need a
     * return value.
     */
    private _handleDbError(error: any, payload: TenderInfoSheetPayload): never {
        if (error?.cause?.code === '22001') {
            const message = error?.cause?.message || error?.message || '';
            this.logger.error(
                `Database constraint error:`,
                JSON.stringify(error, null, 2)
            );

            const yesNoFields = {
                processingFeeRequired: payload.processingFeeRequired,
                tenderFeeRequired: payload.tenderFeeRequired,
                emdRequired: payload.emdRequired,
                pbgRequired: payload.pbgRequired,
                sdRequired: payload.sdRequired,
                ldRequired: payload.ldRequired,
                physicalDocsRequired: payload.physicalDocsRequired,
                reverseAuctionApplicable: payload.reverseAuctionApplicable,
                oemExperience: payload.oemExperience,
            };

            const invalidFields: string[] = [];
            for (const [fieldName, value] of Object.entries(yesNoFields)) {
                if (value !== null && value !== undefined) {
                    const strValue = String(value);
                    if (
                        strValue.length > 5 ||
                        (strValue !== 'YES' &&
                            strValue !== 'NO' &&
                            strValue !== 'EXEMPT')
                    ) {
                        invalidFields.push(`${fieldName}="${strValue}"`);
                    }
                }
            }

            if (message.includes('character varying(5)')) {
                throw new BadRequestException(
                    invalidFields.length > 0
                        ? `Invalid YES/NO field values: ${invalidFields.join(', ')}.`
                        : `One or more YES/NO fields have invalid values. Original error: ${message}`
                );
            }

            throw new BadRequestException(
                `Invalid data: ${message.includes('too long') ? 'One or more values exceed the maximum length. ' : ''}${message}`
            );
        }

        if (error?.code === '23505') {
            throw new BadRequestException(
                'A record with this information already exists.'
            );
        }

        if (
            error instanceof BadRequestException ||
            error instanceof NotFoundException ||
            error instanceof ConflictException
        ) {
            throw error;
        }

        this.logger.error('Unexpected info sheet error:', error);
        throw new InternalServerErrorException(
            'Failed to save tender information. Please check your input and try again.'
        );
    }

    /**
     * Resolves structured tender documents from the tender's documents attribute.
     * Handles both the new structured JSON shape (with schemaVersion: 1)
     * and legacy flat arrays / strings (treating paths[0] as mainTender, rest as otherDocuments).
     */
    resolveTenderDocuments(documents: unknown): ResolvedTenderDocuments {
        if (!documents) {
            throw new BadRequestException('Tender does not have any documents uploaded');
        }

        let parsed: any = documents;
        if (typeof documents === 'string') {
            const trimmed = documents.trim();
            if (!trimmed) {
                throw new BadRequestException('Tender does not have any documents uploaded');
            }
            try {
                parsed = JSON.parse(trimmed);
            } catch {
                // Not valid JSON; fall back to comma-separated or raw string
                if (trimmed.includes(',')) {
                    parsed = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
                } else {
                    parsed = [trimmed];
                }
            }
        }

        // Case 1: Structured JSON Object (schemaVersion 1 or duck-typed structured shape)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const schemaVersion = typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 1;
            const mainTender = typeof parsed.mainTender === 'string' && parsed.mainTender.trim().length > 0
                ? parsed.mainTender.trim()
                : null;
            const atc = Array.isArray(parsed.atc)
                ? parsed.atc.filter((p: unknown): p is string => typeof p === 'string' && p.trim().length > 0)
                : [];
            const boq = typeof parsed.boq === 'string' && parsed.boq.trim().length > 0
                ? parsed.boq.trim()
                : null;
            const otherDocuments = Array.isArray(parsed.otherDocuments)
                ? parsed.otherDocuments.filter((p: unknown): p is string => typeof p === 'string' && p.trim().length > 0)
                : [];

            if (!mainTender && atc.length === 0 && !boq && otherDocuments.length === 0) {
                throw new BadRequestException('Tender does not have any valid document paths');
            }

            const resolvedMainTender = mainTender || atc[0] || boq || otherDocuments[0];
            if (!resolvedMainTender) {
                throw new BadRequestException('Tender does not have any valid document paths');
            }

            return {
                schemaVersion,
                mainTenderPath: resolvedMainTender,
                atcPaths: atc,
                boqPath: boq,
                otherDocumentsPaths: otherDocuments,
            };
        }

        // Case 2: Legacy Flat Array (or parsed comma-separated/single string array)
        if (Array.isArray(parsed)) {
            const validPaths = parsed.filter((p: unknown): p is string => typeof p === 'string' && p.trim().length > 0);
            if (validPaths.length === 0) {
                throw new BadRequestException('Tender does not have any valid document paths');
            }

            const [mainTender, ...otherDocuments] = validPaths;
            return {
                schemaVersion: 1,
                mainTenderPath: mainTender,
                atcPaths: [],
                boqPath: null,
                otherDocumentsPaths: otherDocuments,
            };
        }

        throw new BadRequestException('Tender documents data is in an unparseable format');
    }

    /**
     * Resolves the primary tender document path from the tender's documents attribute.
     */
    resolveTenderPdfPath(documents: unknown): string {
        return this.resolveTenderDocuments(documents).mainTenderPath;
    }

    /**
     * Enqueues an asynchronous PDF extraction job for the specified tender.
     */
    async autoExtractFromPdf(tenderId: number, userId: number, force?: boolean) {
        const tender = await this.tenderInfosService.validateExists(tenderId);
        const resolvedDocs = this.resolveTenderDocuments(tender.documents);

        this.logger.log(`Initiating auto-extraction for tender ${tenderId} from document '${resolvedDocs.mainTenderPath}'`, {
            event_type: 'autoextract_save',
            action: 'extraction_started',
            tenderId,
            mainTenderPath: resolvedDocs.mainTenderPath,
            atcCount: resolvedDocs.atcPaths.length,
            hasBoq: Boolean(resolvedDocs.boqPath),
            userId,
            force: Boolean(force),
        });

        // VolksAI extraction payload: otherDocuments is strictly EXCLUDED to maintain security boundary
        const volksAiPayload: VolksAiExtractionPayload = {
            tenderId,
            pdfPath: resolvedDocs.mainTenderPath,
            mainTenderPath: resolvedDocs.mainTenderPath,
            atcPaths: resolvedDocs.atcPaths,
            boqPath: resolvedDocs.boqPath,
            supportingPaths: resolvedDocs.otherDocumentsPaths.filter((p) => p.toLowerCase().endsWith('.pdf')),
            userId,
            ...(force ? { force: true } : {}),
        };

        const result = await this.pdfExtractionProducer.enqueueExtraction(volksAiPayload);

        return {
            jobId: result.jobId,
            status: result.status,
            message:
                result.status === 'existing_active'
                    ? 'Extraction job is already active/processing for this tender'
                    : result.status === 'existing_completed'
                    ? 'Extraction results already exist and are available'
                    : 'Extraction job enqueued successfully',
        };
    }

    /**
     * Retrieves the durable saved extraction result from PostgreSQL for a tender.
     */
    async getSavedExtraction(tenderId: number) {
        try {
            const [row] = await this.db
                .select()
                .from(tenderExtractions)
                .where(eq(tenderExtractions.tenderId, tenderId))
                .limit(1);

            if (!row) {
                return null;
            }

            let selfClassifiedAtc = false;
            let hasAtc = false;
            const conflicts: Record<string, any> = {};
            if (row.fields && typeof row.fields === 'object') {
                for (const [key, val] of Object.entries(row.fields) as [string, any][]) {
                    if (val?.sources?.self_classified_atc) {
                        selfClassifiedAtc = true;
                    }
                    if (val?.sources?.atc) {
                        hasAtc = true;
                    }
                    if (val?.sources?.has_conflict) {
                        conflicts[key] = val.sources;
                    }
                }
            }

            const isStale = row.extractionVersion === 'stale';
            const evidenceCurrent = isCurrentEvidenceExtractionVersion(row.extractionVersion);
            const metadata = (row.fields as any)?.metadata;
            return {
                tenderId: row.tenderId,
                fields: evidenceCurrent ? row.fields as Record<string, any> : markHistoricalExtractionUnverified(row.fields),
                missing_fields: row.missingFields || [],
                extraction_version: row.extractionVersion || '1.1.0',
                processing_time_ms: row.processingTimeMs || 0,
                updatedAt: row.updatedAt,
                self_classified_atc: selfClassifiedAtc,
                has_atc: hasAtc,
                ambiguous_field_conflicts: conflicts,
                llm_status: metadata?.llm_status || 'ok',
                last_error: metadata?.last_error || null,
                failed_categories: metadata?.failed_categories || [],
                stale: isStale,
                isStale: isStale,
                evidence_validation_status: evidenceCurrent ? 'current' : 'historical_unverified',
            };
        } catch (error: any) {
            const underlyingError = error?.cause?.message || error?.message || String(error);
            this.logger.warn(
                `[AutoExtract] Could not fetch saved extraction for tender ${tenderId}: ${underlyingError}`,
            );
            return null;
        }
    }

    /** Replay persisted verified claims under a selected policy without re-extracting PDFs. */
    async replaySavedExtraction(
        tenderId: number,
        userId: number,
        options: { policyVersion?: string; policySnapshot?: Record<string, unknown> } = {},
    ) {
        const [row] = await this.db
            .select({ fields: tenderExtractions.fields })
            .from(tenderExtractions)
            .where(eq(tenderExtractions.tenderId, tenderId))
            .limit(1);
        if (!row || !row.fields || typeof row.fields !== 'object') {
            throw new NotFoundException(`No saved extraction is available for tender ${tenderId}`);
        }
        const fields = row.fields as Record<string, any>;
        const metadata = fields.metadata || {};
        const storedHistory = metadata.resolution_history;
        const extractions = Array.isArray(storedHistory?.extractions)
            ? storedHistory.extractions
            : storedHistory && typeof storedHistory === 'object'
            ? [storedHistory]
            : [];
        const latestId = storedHistory?.latest_extraction_id;
        const history = extractions.find((entry: any) => entry?.extraction_id === latestId) || extractions[extractions.length - 1];
        if (!history || !history.fields) {
            throw new BadRequestException('Saved extraction has no replayable verified-claim history');
        }

        let policySnapshot = options.policySnapshot;
        if (!policySnapshot && options.policyVersion) {
            const version = (metadata.policy_history || []).find((entry: any) => entry?.policy_version === options.policyVersion);
            policySnapshot = version?.policy_snapshot;
            if (!policySnapshot) {
                throw new BadRequestException(`Policy snapshot ${options.policyVersion} is not available for replay`);
            }
        }

        const serviceUrl = this.configService.get<string>('volksAi.serviceUrl') || 'http://localhost:8001';
        let replayResponse: Response;
        try {
            replayResponse = await fetch(`${serviceUrl.replace(/\/+$/, '')}/extract/replay`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Request-ID': `replay-${tenderId}-${Date.now()}` },
                body: JSON.stringify({ resolution_history: history, policy_snapshot: policySnapshot }),
                signal: AbortSignal.timeout(this.configService.get<number>('volksAi.timeoutMs') || 120000),
            });
        } catch (error: any) {
            throw new InternalServerErrorException(`Policy replay service is unavailable: ${error?.message || error}`);
        }
        if (!replayResponse.ok) {
            throw new BadRequestException(`Policy replay failed with HTTP ${replayResponse.status}: ${await replayResponse.text()}`);
        }
        const replayResult = await replayResponse.json() as { replay: Record<string, any>; resolution_history: Record<string, any> };
        const updatedHistory = replayResult.resolution_history;
        const updatedExtractions = extractions.map((entry: any) =>
            entry?.extraction_id === updatedHistory.extraction_id ? updatedHistory : entry,
        );
        const nextHistory = {
            schema_version: storedHistory?.schema_version ?? updatedHistory.schema_version ?? 1,
            latest_extraction_id: storedHistory?.latest_extraction_id ?? updatedHistory.extraction_id,
            extractions: updatedExtractions,
        };
        await this.db
            .update(tenderExtractions)
            .set({ fields: { ...fields, metadata: { ...metadata, resolution_history: nextHistory } } })
            .where(eq(tenderExtractions.tenderId, tenderId));

        this.logger.info(`Replayed tender ${tenderId} extraction under policy ${replayResult.replay?.policy_version}`, {
            action: 'extraction_policy_replayed', tenderId, userId,
            replayId: replayResult.replay?.replay_id,
            policyVersion: replayResult.replay?.policy_version,
        });
        return replayResult;
    }

    /**
     * Explicitly saves or updates the extracted data for a tender in PostgreSQL,
     * emitting full structured telemetry for the save lifecycle.
     */
    async saveExtractionResult(
        tenderId: number,
        data: {
            fields: Record<string, any>;
            missing_fields?: string[];
            extraction_version?: string;
            processing_time_ms?: number;
            llm_status?: string;
            failed_categories?: string[];
        },
        userId: number,
    ) {
        await this.tenderInfosService.validateExists(tenderId);

        // Retrieve existing metadata if caller sends none (never default to 'ok')
        let existingMetadata: any = null;
        const callerLlmStatus = data.llm_status ?? (data.fields as any)?.metadata?.llm_status;
        const callerFailedCats = data.failed_categories ?? (data.fields as any)?.metadata?.failed_categories;

        if (callerLlmStatus === undefined || callerFailedCats === undefined) {
            try {
                const [storedRow] = await this.db
                    .select({ fields: tenderExtractions.fields })
                    .from(tenderExtractions)
                    .where(eq(tenderExtractions.tenderId, tenderId))
                    .limit(1);
                if (storedRow && storedRow.fields && typeof storedRow.fields === 'object') {
                    existingMetadata = (storedRow.fields as any)?.metadata;
                }
            } catch {
                // Ignore DB read error on missing table or initial write
            }
        }

        const effectiveLlmStatus =
            callerLlmStatus !== undefined
                ? callerLlmStatus
                : existingMetadata?.llm_status !== undefined
                ? existingMetadata.llm_status
                : null; // NEVER default to "ok"

        const effectiveFailedCategories =
            callerFailedCats !== undefined
                ? callerFailedCats
                : existingMetadata?.failed_categories !== undefined
                ? existingMetadata.failed_categories
                : [];

        const callerLastError =
            (data as any)?.last_error ?? (data.fields as any)?.metadata?.last_error;
        const effectiveLastError =
            callerLastError !== undefined
                ? callerLastError
                : existingMetadata?.last_error !== undefined
                ? existingMetadata.last_error
                : null;

        const fieldsToPersist: Record<string, any> = {
            ...data.fields,
            metadata: {
                ...((data.fields as any)?.metadata || {}),
                llm_status: effectiveLlmStatus,
                failed_categories: effectiveFailedCategories,
                ...(effectiveLastError !== null && effectiveLastError !== undefined ? { last_error: effectiveLastError } : {}),
            },
        };

        // Extraction-owned keys only: preserved keys (e.g. biddingRequirementsAnalysis) are
        // carried over from the stored row and must not skew the save verification below.
        const fieldsCount = countExtractionFieldKeys(fieldsToPersist);

        this.logger.log(`[AutoExtract] Save request initiated for tender ${tenderId}`, {
            event_type: 'autoextract_save',
            action: 'save_request_sent',
            tenderId,
            userId,
            fieldsCount,
        });

        try {
            await this.db
                .insert(tenderExtractions)
                .values({
                    tenderId,
                    fields: fieldsToPersist,
                    missingFields: data.missing_fields || [],
                    // This deprecated client save path has no source material with
                    // which to prove current evidence, so caller-supplied versions
                    // must never promote data to current verification.
                    extractionVersion: 'legacy-unverified',
                    processingTimeMs: data.processing_time_ms || null,
                    userId,
                    updatedAt: new Date(),
                })
                .onConflictDoUpdate({
                    target: tenderExtractions.tenderId,
                    set: {
                        // Replace the extraction data but keep other features' cached keys
                        // (the bidding-requirements analysis) instead of wiping them.
                        fields: extractionFieldsUpsertValue(fieldsToPersist),
                        missingFields: data.missing_fields || [],
                        extractionVersion: 'legacy-unverified',
                        processingTimeMs: data.processing_time_ms || null,
                        userId,
                        updatedAt: new Date(),
                    },
                });

            this.logger.log(`[AutoExtract] Extraction saved successfully for tender ${tenderId}`, {
                event_type: 'autoextract_save',
                action: 'save_success',
                tenderId,
                userId,
                fieldsCount,
            });

            // Follow-up check: confirm persisted data matches
            const [saved] = await this.db
                .select()
                .from(tenderExtractions)
                .where(eq(tenderExtractions.tenderId, tenderId))
                .limit(1);

            const verified = Boolean(saved && countExtractionFieldKeys(saved.fields as Record<string, unknown>) === fieldsCount);

            this.logger.log(`[AutoExtract] Follow-up check: verified=${verified} for tender ${tenderId}`, {
                event_type: 'autoextract_save',
                action: 'followup_check',
                tenderId,
                verified,
                persistedFieldsCount: saved ? countExtractionFieldKeys(saved.fields as Record<string, unknown>) : 0,
            });

            return {
                success: true,
                tenderId,
                fieldsCount,
                verified,
            };
        } catch (error: any) {
            const underlyingError = error?.cause?.message || error?.message || String(error);
            const fallbackRecoveryPayload = {
                tag: 'EXTRACTION_FALLBACK_RECOVERY',
                tenderId,
                jobId: null,
                userId,
                failureTimestamp: new Date().toISOString(),
                error: underlyingError,
                rawExtraction: {
                    fields: data.fields,
                    missing_fields: data.missing_fields || [],
                    extraction_version: 'legacy-unverified',
                    processing_time_ms: data.processing_time_ms || null,
                },
            };

            this.logger.error(
                `[EXTRACTION_FALLBACK_RECOVERY] Failed to persist extraction to database: ${JSON.stringify(fallbackRecoveryPayload)}`,
                {
                    event_type: 'autoextract_save',
                    action: 'save_failure_fallback_logged',
                    tenderId,
                    userId,
                    error: underlyingError,
                    stack: error?.stack,
                    fallbackRecoveryPayload,
                },
            );
            throw error;
        }
    }

    /**
     * Retrieves the current execution status or extraction results for a BullMQ job.
     */
    async getAutoExtractStatus(jobId: string) {
        const jobStatus = await this.pdfExtractionProducer.getJobStatus(jobId);
        if (!jobStatus) {
            throw new NotFoundException(`Extraction job with ID '${jobId}' not found`);
        }

        if (jobStatus.state === 'completed') {
            const extractionVersion = jobStatus.result?.extraction_version ?? '1.1.0';
            const evidenceCurrent = isCurrentEvidenceExtractionVersion(extractionVersion);
            const metadata = (jobStatus.result?.fields as any)?.metadata;
            return {
                jobId: jobStatus.jobId,
                status: 'completed',
                fields: evidenceCurrent
                    ? jobStatus.result?.fields ?? {}
                    : markHistoricalExtractionUnverified(jobStatus.result?.fields),
                missing_fields: jobStatus.result?.missing_fields ?? [],
                extraction_version: extractionVersion,
                evidence_validation_status: evidenceCurrent ? 'current' : 'historical_unverified',
                processing_time_ms: jobStatus.result?.processing_time_ms ?? 0,
                self_classified_atc: jobStatus.result?.self_classified_atc,
                has_atc: jobStatus.result?.has_atc,
                ambiguous_field_conflicts: jobStatus.result?.ambiguous_field_conflicts,
                documentIdentityCheck: jobStatus.result?.documentIdentityCheck,
                llm_status: jobStatus.result?.llm_status ?? metadata?.llm_status ?? 'ok',
                failed_categories: jobStatus.result?.failed_categories ?? metadata?.failed_categories ?? [],
            };
        }

        if (jobStatus.state === 'failed') {
            return {
                jobId: jobStatus.jobId,
                status: 'failed',
                error: jobStatus.failedReason || 'PDF extraction job encountered an unrecoverable failure',
            };
        }

        return {
            jobId: jobStatus.jobId,
            status: 'processing',
            state: jobStatus.state,
            progress: jobStatus.progress ?? null,
        };
    }
}

export { TenderInfoSheetsService as InfoSheetsService };
