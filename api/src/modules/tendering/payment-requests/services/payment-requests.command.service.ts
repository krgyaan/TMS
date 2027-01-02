import { tenderInformation } from '@/db/schemas';
import { users } from '@/db/schemas/auth/users.schema';
import { AppLogger } from '@/logger/app-logger.service';
import { ValidatedUser } from '@/modules/auth/strategies/jwt.strategy';
import { TenderInfosService } from '@/modules/tendering/tenders/tenders.service';
import { TimersService } from '@/modules/timers/timers.service';
import type { DbInstance } from '@db';
import { DRIZZLE } from '@db/database.module';
import { instrumentBgDetails, instrumentChequeDetails, instrumentDdDetails, instrumentFdrDetails, instrumentStatusHistory, instrumentTransferDetails, paymentInstruments, paymentRequestMom, paymentRequests } from '@db/schemas/tendering/payment-requests.schema';
import { instrumentSuretyBondDetails } from '@db/schemas/tendering/instrument-surety-bond-details.schema';
import { paymentRequests as opsPaymentRequests } from '@db/schemas/operations/payment-requests.schema';
import { beneficiaries } from '@db/schemas/operations/beneficiaries.schema';
import { projects } from '@db/schemas/master/projects.schema';
import { purchaseOrders } from '@db/schemas/operations/purchase-orders.schema';
import { vendorWorkOrders } from '@db/schemas/operations/vendor-work-orders.schema';
import { GROUPS } from '@/config/groups';
import { OpenwaService } from '@/openwa/openwa.service';
import { buildChequeActionAppUrl, buildChequeRequestMessage } from '@/modules/operations/operation-notification.service';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, forwardRef } from '@nestjs/common';
import { PaymentRequestService } from '@/modules/operations/payment-requests/payment-request.service';
import { OperationNotificationService } from '@/modules/operations/operation-notification.service';
import { and, desc, eq, inArray, like } from 'drizzle-orm';
import type { CreateMomRemarkDto } from '../dto/payment-mom.dto';
import type { CreatePaymentRequestDto, PaymentPurpose, UpdatePaymentRequestDto, UpdateStatusDto } from '../dto/payment-requests.dto';
import { PaymentRequestsNotificationService } from './payment-requests-notification.service';
import { extractAmountFromDetails, extractPurposeFromDetails, extractProjectBgPurpose, extractProjectFdrPurpose } from './payment-requests.shared';

@Injectable()
export class PaymentRequestsCommandService {
    private readonly logger;

    constructor(
        private readonly appLogger: AppLogger,
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly tenderInfosService: TenderInfosService,
        @Inject(forwardRef(() => PaymentRequestsNotificationService))
        private readonly notificationService: PaymentRequestsNotificationService,
        private readonly timersService: TimersService,
        @Inject(forwardRef(() => PaymentRequestService))
        private readonly paymentRequestService: PaymentRequestService,
        private readonly operationNotification: OperationNotificationService,
        private readonly openwa: OpenwaService,
    ) {
        this.logger = this.appLogger.withContext(PaymentRequestsCommandService.name);
    }

    // ============================================================================
    // Create Methods
    // ============================================================================

    async create(
        tenderId: number,
        payload: CreatePaymentRequestDto,
        userId?: number,
        options?: { tx?: any; skipBackground?: boolean }
    ) {
        this.logger.log(`Creating payment request for tender: ${JSON.stringify(payload)}`);
        const isNonTmsRequest = payload.type === 'Old Entries' || payload.type === 'Other Than Tender';

        let tender: any = null;
        let currentTender: any = null;
        let infoSheet: any = null;

        // Fetch tender data for TMS requests
        if (!isNonTmsRequest && tenderId > 0) {
            tender = await this.tenderInfosService.getTenderForPayment(tenderId);
            currentTender = await this.tenderInfosService.findById(tenderId);

            [infoSheet] = await this.db
                .select()
                .from(tenderInformation)
                .where(eq(tenderInformation.tenderId, tenderId))
                .limit(1);
        }

        // For non-TMS requests, create minimal tender from payload
        if (isNonTmsRequest) {
            tender = {
                tenderNo: payload.tenderNo || 'NA',
                tenderName: payload.tenderName || null,
                dueDate: payload.dueDate ? new Date(payload.dueDate) : null,
                emd: null,
                tenderFees: null,
            };
        }

        // BI payment cheque created from Operations > Raise Payment: run the
        // shared WC insurance + PO/VWO approval/limit guards before creating anything.
        if (isNonTmsRequest && payload.EMD?.mode === 'CHEQUE') {
            const chequeDetails = payload.EMD.details;
            const chequeAmount = extractAmountFromDetails('CHEQUE', chequeDetails);
            await this.paymentRequestService.validatePaymentRequestConstraints(
                {
                    projectId: payload.projectId,
                    paymentAgainst: chequeDetails.paymentAgainst,
                    purchaseOrderId: chequeDetails.purchaseOrderId,
                    vendorWorkOrderId: chequeDetails.vendorWorkOrderId,
                    amount: chequeAmount,
                },
                { requireApprovedOrder: true },
            );
        }

        const createdRequests: any[] = [];
        const results: any[] = [];
        let emdRequested = false;

        const executeCreation = async (tx: any) => {
            // Create EMD request
            if (payload.EMD?.mode && payload.EMD?.details) {
                emdRequested = true;
                const emdAmount = isNonTmsRequest
                    ? extractAmountFromDetails(payload.EMD.mode, payload.EMD.details)
                    : Number(tender?.emd) || 0;
                const emdRemarks = payload.remarks
                    || (payload.EMD.mode === 'DD' && payload.projectId && payload.EMD.details?.ddRemarks
                        ? String(payload.EMD.details.ddRemarks)
                        : `${payload.EMD.mode} Details`);

                const isBlankNonTmsCheque = isNonTmsRequest && payload.EMD.mode === 'CHEQUE';

                if (emdAmount > 0 || isBlankNonTmsCheque) {
                    const emdPurpose = (payload.projectId || payload.preserveBgPurpose) && payload.EMD.mode === 'BG'
                        ? extractProjectBgPurpose(payload.EMD.details)
                        : (payload.projectId || payload.preserveFdrPurpose) && payload.EMD.mode === 'FDR'
                            ? extractProjectFdrPurpose(payload.EMD.details)
                            : extractPurposeFromDetails(payload.EMD.mode, payload.EMD.details, 'EMD');
                    const request = await this.createPaymentRequest(
                        tx,
                        tenderId,
                        emdPurpose,
                        emdAmount,
                        tender,
                        userId,
                        payload.type,
                        payload.tenderNo,
                        payload.tenderName,
                        payload.dueDate,
                        emdRemarks,
                        payload.team,
                        payload.projectId
                    );
                    createdRequests.push(request);

                    const instrument = await this.createInstrumentWithDetails(
                        tx,
                        request.id,
                        payload.EMD.mode,
                        payload.EMD.details,
                        emdAmount,
                        userId
                    );
                    results.push({ request, instrument });

                    // Auto-create Cheque after DD creation (FDR no longer auto-creates a Cheque)
                    if (payload.EMD.mode === 'DD' && instrument) {
                        const chequeResult = await this.autoCreateChequeFromDdFdr(
                            tx,
                            request,
                            instrument,
                            userId
                        );
                        if (chequeResult) {
                            results.push({ request, instrument: chequeResult, isAutoCreatedCheque: true });
                        }
                    }

                    // Auto-create Maker Request in project_payment_requests for Pay on Portal / Bank Transfer
                    if ((payload.EMD.mode === 'BANK_TRANSFER' || payload.EMD.mode === 'PORTAL') && instrument) {
                        try {
                            const makerRequest = await this.autoCreateProjectPaymentRequest(
                                tx, request, instrument, payload.EMD.mode, userId
                            );
                            if (makerRequest) {
                                results.push({ request, instrument, makerRequest, isAutoCreatedMakerRequest: true });
                            }
                        } catch (error) {
                            this.logger.warn(`Failed to auto-create project payment request for EMD payment request ${request.id}:`, error);
                        }
                    }

                    // Auto-create Maker Request (Pay on Portal) for Surety Bond premium
                    if (payload.EMD.mode === 'SURETY_BOND' && instrument) {
                        try {
                            const makerRequest = await this.autoCreateSuretyBondMakerRequest(
                                tx, request, instrument, payload.EMD.details, tender, userId
                            );
                            if (makerRequest) {
                                results.push({ request, instrument, makerRequest, isAutoCreatedMakerRequest: true });
                            }
                        } catch (error) {
                            this.logger.warn(`Failed to auto-create maker request for Surety Bond payment request ${request.id}:`, error);
                        }
                    }
                }
            }

            // Create Tender Fee request
            if (payload.TENDER_FEES?.mode && payload.TENDER_FEES?.details) {
                const tfAmount = isNonTmsRequest
                    ? extractAmountFromDetails(payload.TENDER_FEES.mode, payload.TENDER_FEES.details)
                    : Number(tender?.tenderFees) || 0;
                const tfRemarks = isNonTmsRequest
                    ? `${payload.TENDER_FEES.mode} Details`
                    : `${payload.TENDER_FEES.mode} Details`;

                if (tfAmount > 0) {
                    const request = await this.createPaymentRequest(
                        tx,
                        tenderId,
                        extractPurposeFromDetails(payload.TENDER_FEES.mode, payload.TENDER_FEES.details, 'Tender Fee'),
                        tfAmount,
                        tender,
                        userId,
                        payload.type,
                        payload.tenderNo,
                        payload.tenderName,
                        payload.dueDate,
                        tfRemarks,
                        payload.team,
                        payload.projectId
                    );
                    createdRequests.push(request);

                    const instrument = await this.createInstrumentWithDetails(
                        tx,
                        request.id,
                        payload.TENDER_FEES.mode,
                        payload.TENDER_FEES.details,
                        tfAmount,
                        userId
                    );
                    results.push({ request, instrument });

                    // Auto-create Cheque after DD creation
                    if (payload.TENDER_FEES.mode === 'DD' && instrument) {
                        const chequeResult = await this.autoCreateChequeFromDdFdr(
                            tx,
                            request,
                            instrument,
                            userId
                        );
                        if (chequeResult) {
                            results.push({ request, instrument: chequeResult, isAutoCreatedCheque: true });
                        }
                    }

                    // Auto-create Maker Request in project_payment_requests for Pay on Portal / Bank Transfer
                    if ((payload.TENDER_FEES.mode === 'BANK_TRANSFER' || payload.TENDER_FEES.mode === 'PORTAL') && instrument) {
                        try {
                            const makerRequest = await this.autoCreateProjectPaymentRequest(
                                tx,
                                request,
                                instrument,
                                payload.TENDER_FEES.mode,
                                userId
                            );
                            if (makerRequest) {
                                results.push({ request, instrument, makerRequest, isAutoCreatedMakerRequest: true });
                            }
                        } catch (error) {
                            this.logger.warn(`Failed to auto-create project payment request for Tender Fee payment request ${request.id}:`, error);
                        }
                    }
                }
            }

            // Create Processing Fee request
            if (payload.PROCESSING_FEES?.mode && payload.PROCESSING_FEES?.details) {
                const pfAmount = isNonTmsRequest
                    ? extractAmountFromDetails(payload.PROCESSING_FEES.mode, payload.PROCESSING_FEES.details)
                    : (Number(infoSheet?.processingFeeAmount) || 0);
                const pfRemarks = isNonTmsRequest
                    ? `${payload.PROCESSING_FEES.mode} Details`
                    : `${payload.PROCESSING_FEES.mode} Details`;

                if (pfAmount > 0) {
                    const request = await this.createPaymentRequest(
                        tx,
                        tenderId,
                        extractPurposeFromDetails(payload.PROCESSING_FEES.mode, payload.PROCESSING_FEES.details, 'Processing Fee'),
                        pfAmount,
                        tender,
                        userId,
                        payload.type,
                        payload.tenderNo,
                        payload.tenderName,
                        payload.dueDate,
                        pfRemarks,
                        payload.team,
                        payload.projectId
                    );
                    createdRequests.push(request);

                    const instrument = await this.createInstrumentWithDetails(
                        tx,
                        request.id,
                        payload.PROCESSING_FEES.mode,
                        payload.PROCESSING_FEES.details,
                        pfAmount,
                        userId
                    );
                    results.push({ request, instrument });

                    // Auto-create Cheque after DD creation
                    if (payload.PROCESSING_FEES.mode === 'DD' && instrument) {
                        const chequeResult = await this.autoCreateChequeFromDdFdr(
                            tx,
                            request,
                            instrument,
                            userId
                        );
                        if (chequeResult) {
                            results.push({ request, instrument: chequeResult, isAutoCreatedCheque: true });
                        }
                    }

                    // Auto-create Maker Request in project_payment_requests for Pay on Portal / Bank Transfer
                    if ((payload.PROCESSING_FEES.mode === 'BANK_TRANSFER' || payload.PROCESSING_FEES.mode === 'PORTAL') && instrument) {
                        try {
                            const makerRequest = await this.autoCreateProjectPaymentRequest(
                                tx,
                                request,
                                instrument,
                                payload.PROCESSING_FEES.mode,
                                userId
                            );
                            if (makerRequest) {
                                results.push({ request, instrument, makerRequest, isAutoCreatedMakerRequest: true });
                            }
                        } catch (error) {
                            this.logger.warn(`Failed to auto-create project payment request for Processing Fee payment request ${request.id}:`, error);
                        }
                    }
                }
            }
        };

        if (options?.tx) {
            await executeCreation(options.tx);
        } else {
            await this.db.transaction(executeCreation);
        }

        if (createdRequests.length === 0) {
            throw new BadRequestException(
                'No payment request could be created. Please provide valid payment details.'
            );
        }

        // Background operations
        if (!options?.skipBackground) {
            this.handleBackgroundOperations(results, tenderId, tender, userId, emdRequested, isNonTmsRequest)
                .catch((error) => {
                    this.logger.error('Background operations failed:', error);
                });
        }

        this.logger.log(`Payment request created successfully: ${JSON.stringify(results)}`);
        return results;
    }

    /**
     * Send the BG-created notification for an instrument created inside a caller-owned transaction.
     */
    async notifyBgCreated(instrumentId: number) {
        try {
            await this.operationNotification.notifyBgCreated(instrumentId);
        } catch (error) {
            this.logger.error(`Failed to notify BG created for instrument ${instrumentId}:`, error);
        }
    }

    /**
     * Handle background operations asynchronously after HTTP response
     * - Send email notifications for Bank Transfer and Portal Payment
     * - Stop timer if EMD was requested
     * - Update tender status to 5 if tender_id exists
     */
    private async handleBackgroundOperations(
        results: Array<{
            request: any;
            instrument: any;
            isAutoCreatedCheque?: boolean;
            isAutoCreatedMakerRequest?: boolean;
        }>,
        tenderId: number,
        tender: any,
        userId: number | undefined,
        emdRequested: boolean,
        isNonTmsRequest: boolean
    ): Promise<void> {
        try {
            // Send email notifications for each instrument
            const processedSuretyBondIds = new Set<number>();
            for (const { request, instrument, isAutoCreatedCheque, isAutoCreatedMakerRequest } of results) {
                try {
                    const mode = instrument.instrumentType;

                    if (!isAutoCreatedCheque && mode === 'Cheque') {
                        await this.sendNewChequeWhatsAppDirect(instrument.id);
                    }

                    if (!isAutoCreatedCheque && mode === 'DD') {
                        await this.operationNotification.notifyDdCreated(instrument.id);
                        continue;
                    }

                    // The maker-request entry reuses the same Surety Bond instrument,
                    // so skip it to avoid sending the request email twice.
                    if (mode === 'Surety Bond') {
                        if (isAutoCreatedMakerRequest || processedSuretyBondIds.has(instrument.id)) {
                            continue;
                        }
                        processedSuretyBondIds.add(instrument.id);
                        await this.operationNotification.notifySuretyBondCreated(instrument.id);
                    }

                    if (mode === 'FDR') {
                        await this.operationNotification.notifyFdrCreated(instrument.id);
                    }

                    if (mode === 'BG') {
                        await this.operationNotification.notifyBgCreated(instrument.id);
                        continue;
                    }

                    await this.notificationService.sendPaymentInstrumentEmail(
                        instrument.id,
                        mode,
                        request.purpose,
                        tenderId,
                        tender,
                        userId || 0
                    );
                } catch (error) {
                    this.logger.error(
                        `Failed to send email for instrument ${instrument?.id} (${instrument?.instrumentType}): ${error instanceof Error ? error.message : String(error)}`
                    );
                }
            }

            // Stop timer if EMD was requested (only for TMS requests)
            if (emdRequested && userId && !isNonTmsRequest && tenderId > 0) {
                try {
                    this.logger.log(`Stopping timer for tender ${tenderId} after EMD requested`);
                    await this.timersService.stopTimer({
                        entityType: 'TENDER',
                        entityId: tenderId,
                        stage: 'emd_requested',
                        userId: userId,
                        reason: 'EMD requested'
                    });
                    this.logger.log(`Successfully stopped emd_requested timer for tender ${tenderId}`);
                } catch (error) {
                    if (error instanceof ConflictException) {
                        this.logger.warn(`Timer conflict for tender ${tenderId} after EMD requested — skipping`);
                    } else {
                        this.logger.error(`Failed to stop timer for tender ${tenderId} after EMD requested:`, error);
                    }
                }
            }

            // Update tender status to 5 if tender_id exists (only for TMS requests)
            if (!isNonTmsRequest && tenderId > 0) {
                try {
                    this.logger.log(`Updating tender ${tenderId} status to 5`);
                    await this.tenderInfosService.updateStatus(tenderId, 5, userId || 0, 'Payment request created');
                    this.logger.log(`Successfully updated tender ${tenderId} status to 5`);
                } catch (error) {
                    this.logger.error(`Failed to update tender ${tenderId} status to 5:`, error);
                }
            }
        } catch (error) {
            this.logger.error('Unexpected error in background operations:', error);
            throw error;
        }
    }

    /**
     * Temporary testing path: send the New Cheque Requested WhatsApp directly
     * from the API process (bypassing the BullMQ operation-notification queue).
     */
    private async sendNewChequeWhatsAppDirect(instrumentId: number): Promise<void> {
        try {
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
                return;
            }
            if (!row.projectId) {
                return;
            }

            const text = buildChequeRequestMessage(row, buildChequeActionAppUrl(instrumentId));

            await this.openwa.sendText(GROUPS.PAYMENTS, text, undefined, {
                eventType: 'cheque_requested',
                referenceType: 'payment_instrument',
                referenceId: instrumentId,
            });
        } catch {
            // WhatsApp failures must not fail payment request creation.
        }
    }

    // ============================================================================
    // Update Methods
    // ============================================================================

    async update(requestId: number, payload: UpdatePaymentRequestDto, user?: ValidatedUser) {
        this.logger.log(`Updating payment request: ${requestId}`);
        const [existing] = await this.db
            .select()
            .from(paymentRequests)
            .where(eq(paymentRequests.id, requestId))
            .limit(1);

        if (!existing) {
            throw new NotFoundException(`Payment request ${requestId} not found`);
        }

        const instruments = await this.db
            .select()
            .from(paymentInstruments)
            .where(and(
                eq(paymentInstruments.requestId, requestId),
                eq(paymentInstruments.isActive, true)
            ));

        await this.db.transaction(async (tx) => {
            // Update request level fields if provided
            const purpose = existing.purpose;
            const requestData = (payload[purpose] || payload[purpose.toLowerCase()] || payload.EMD);
            
            if (requestData?.details) {
                const amount = requestData.details.amountRequired || 
                              requestData.details.sbAmount ||
                              requestData.details.btAmount || 
                              requestData.details.portalAmount || 
                              requestData.details.ddAmount || 
                              requestData.details.fdrAmount || 
                              requestData.details.bgAmount || 
                              requestData.details.chequeAmount || 
                              requestData.details[`${purpose === 'EMD' ? 'emd' : purpose === 'Tender Fee' ? 'tf' : 'pf'}Amount`] || 
                              existing.amountRequired;
                
                await tx
                    .update(paymentRequests)
                    .set({
                        amountRequired: amount.toString(),
                        remarks: requestData.details.remarks || existing.remarks,
                    })
                    .where(eq(paymentRequests.id, requestId));
            }

            // Update each instrument
            for (const instrument of instruments) {
                const instrPurpose = instrument.purpose || purpose;
                const details = (payload[instrPurpose] || payload[instrPurpose.toLowerCase()] || requestData)?.details;
                if (details) {
                    await this.updateInstrumentWithDetails(
                        tx,
                        instrument.id,
                        instrument.instrumentType as string,
                        details
                    );
                }
            }
        });

        this.logger.log(`Payment request updated successfully: ${requestId}`);

        for (const instrument of instruments) {
            if (instrument.instrumentType === 'BG') {
                await this.db
                    .update(instrumentBgDetails)
                    .set({
                        updatedBy: user?.id ?? null,
                        updatedAt: new Date(),
                    })
                    .where(eq(instrumentBgDetails.instrumentId, instrument.id));

                await this.operationNotification.notifyBgUpdated(instrument.id, {
                    updatedByName: user?.name ?? null,
                });
            } else if (instrument.instrumentType === 'Surety Bond') {
                await this.operationNotification.notifySuretyBondUpdated(instrument.id, {
                    updatedByName: user?.name ?? null,
                });
            } else if (instrument.instrumentType === 'FDR') {
                await this.operationNotification.notifyFdrUpdated(instrument.id, {
                    updatedByName: user?.name ?? null,
                });
            } else if (instrument.instrumentType === 'DD') {
                await this.operationNotification.notifyDdUpdated(instrument.id, {
                    updatedByName: user?.name ?? null,
                });
            }
        }

        return this.findById(requestId);
    }

    async updateStatus(requestId: number, payload: UpdateStatusDto) {
        this.logger.log(`Updating payment request status: ${requestId}`);
        const [existing] = await this.db
            .select()
            .from(paymentRequests)
            .where(eq(paymentRequests.id, requestId))
            .limit(1);

        if (!existing) {
            throw new NotFoundException(`Payment request ${requestId} not found`);
        }

        await this.db
            .update(paymentRequests)
            .set({
                status: payload.status,
                remarks: payload.remarks || existing.remarks,
            })
            .where(eq(paymentRequests.id, requestId));

        this.logger.log(`Payment request status updated successfully: ${requestId}`);
        return this.findById(requestId);
    }

    async updateConsentForPay(instrumentId: number, consentRemark: string, user: ValidatedUser) {
        const now = new Date();
        const formattedDate = now.toLocaleString('en-GB', {
            day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
        });
        const newEntry = `${consentRemark} - on ${formattedDate} by ${user.name}`;

        const [instrument] = await this.db
            .select({ consentForPay: paymentInstruments.consentForPay })
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument) {
            throw new NotFoundException(`Instrument ${instrumentId} not found`);
        }

        const updatedConsent = instrument.consentForPay
            ? `${newEntry}\n---\n${instrument.consentForPay}`
            : newEntry;

        await this.db
            .update(paymentInstruments)
            .set({ consentForPay: updatedConsent })
            .where(eq(paymentInstruments.id, instrumentId));

        this.logger.log(`Consent for pay updated for instrument ${instrumentId}`);
        return { consentForPay: updatedConsent };
    }

    // ============================================================================
    // Private Helpers - Payment Request
    // ============================================================================

    private async createPaymentRequest(
        tx: any,
        tenderId: number,
        purpose: PaymentPurpose,
        amount: number,
        tender: any,
        userId?: number,
        type?: string,
        tenderNo?: string,
        tenderName?: string,
        dueDate?: string,
        remarks?: string,
        team?: number,
        projectId?: number
    ) {
        this.logger.log(`Creating payment request: ${purpose} - Amount: ${amount}`);
        const effectiveDueDate = tender?.dueDate 
            ? new Date(tender.dueDate) 
            : dueDate 
                ? new Date(dueDate) 
                : null;

        const [request] = await tx
            .insert(paymentRequests)
            .values({
                tenderId: tenderId,
                type: type || 'TMS',
                tenderNo: tenderNo || tender?.tenderNo || 'NA',
                projectName: tenderName || tender?.tenderName,
                dueDate: effectiveDueDate,
                requestedBy: userId,
                purpose: purpose,
                amountRequired: amount.toString(),
                status: 'Pending',
                remarks: remarks || 'Payment Request',
                team: team || null,
                projectId: projectId ?? null,
            })
            .returning()
            .execute();

        this.logger.log(`Payment request created successfully: ${JSON.stringify(request)}`);
        return request;
    }

    private async createInstrumentWithDetails(
        tx: any,
        requestId: number,
        mode: string,
        details: any,
        amount: number,
        userId?: number
    ) {
        this.logger.log(`Creating instrument with details: ${JSON.stringify(details)}`);
        const instrumentTypeMap: Record<string, string> = {
            'DD': 'DD',
            'FDR': 'FDR',
            'BG': 'BG',
            'CHEQUE': 'Cheque',
            'BANK_TRANSFER': 'Bank Transfer',
            'PORTAL': 'Portal Payment',
            'SURETY_BOND': 'Surety Bond'
        };

        const shorthand = mode === 'BANK_TRANSFER' ? 'bt' : mode === 'PORTAL' ? 'portal' : mode.toLowerCase();
        const isSuretyBond = mode === 'SURETY_BOND';

        // Build structured courier address JSONB for DD/FDR/Cheque
        const courierAddressJson = (mode === 'DD' || mode === 'CHEQUE') ? {
            name: details[`${shorthand}CourierName`] || null,
            phone: details[`${shorthand}CourierPhone`] || null,
            line1: details[`${shorthand}CourierAddressLine1`] || null,
            line2: details[`${shorthand}CourierAddressLine2`] || null,
            city: details[`${shorthand}CourierCity`] || null,
            state: details[`${shorthand}CourierState`] || null,
            pincode: details[`${shorthand}CourierPincode`] || null,
            org: details[`${shorthand}CourierOrg`] || null,
            empFrom: details[`${shorthand}CourierEmpFrom`] ?? null,
            delDate: details[`${shorthand}CourierDelDate`] || null,
            urgency: details[`${shorthand}CourierUrgency`] ?? null,
        } : (mode === 'FDR' || mode === 'BG') ? {
            // BG-style Courier Dispatch block (BG and FDR request forms).
            org: details[`${shorthand}CourierOrg`] || details.bgCourierOrg || null,
            name: details[`${shorthand}CourierName`] || details.bgCourierName || null,
            phone: details[`${shorthand}CourierPhone`] || details.bgCourierPhone || null,
            line1: details[`${shorthand}CourierAddrLine1`] || details.bgCourierAddrLine1 || null,
            line2: details[`${shorthand}CourierAddrLine2`] || details.bgCourierAddrLine2 || null,
            city: details[`${shorthand}CourierCity`] || details.bgCourierCity || null,
            state: details[`${shorthand}CourierState`] || details.bgCourierState || null,
            pincode: details[`${shorthand}CourierPincode`] || details.bgCourierPincode || null,
            empFrom: details[`${shorthand}CourierEmpFrom`] ?? details.bgCourierEmpFrom ?? null,
            delDate: details[`${shorthand}CourierDelDate`] || details.bgCourierDelDate || null,
            urgency: details[`${shorthand}CourierUrgency`] ?? details.bgCourierUrgency ?? null,
            docs: details[`${shorthand}CourierDocs`] ?? details.bgCourierDocs ?? [],
        } : null;

        // FDR courier dispatch is created later, on the first Stage 2
        // (Accounts Form 2) save in the BI dashboard. The address captured here
        // is stored on the instrument and reused at that point.

        const structuredCourierAddress = [
            details[`${shorthand}CourierAddressLine1`] || details[`${shorthand}CourierAddrLine1`] || details.bgCourierAddrLine1,
            details[`${shorthand}CourierAddressLine2`] || details[`${shorthand}CourierAddrLine2`] || details.bgCourierAddrLine2,
            details[`${shorthand}CourierCity`] || details.bgCourierCity,
            details[`${shorthand}CourierState`] || details.bgCourierState,
            details[`${shorthand}CourierPincode`] || details.bgCourierPincode,
        ].filter(Boolean).join(', ');

        const [instrument] = await tx
            .insert(paymentInstruments)
            .values({
                requestId: requestId,
                instrumentType: instrumentTypeMap[mode] || mode,
                purpose: isSuretyBond ? (details.sbPurpose || 'EMD') : (details[`${shorthand}Purpose`] || null),
                amount: amount.toString(),
                favouring: (details[`${shorthand}Favouring`] || details.btAccountName || details.portalName) || null,
                payableAt: (details[`${shorthand}PayableAt`] || details.bgAddress) || null,
                issueDate: isSuretyBond ? (details.bondStartDate || null) : ((details[`${shorthand}Date`] || details.bgDate) || null),
                expiryDate: isSuretyBond ? (details.bondEndDate || null) : ((details[`${shorthand}ExpiryDate`] || details.bgExpiryDate || details.fdrExpiryDate) || null),
                courierAddress: (details[`${shorthand}CourierAddress`] || details.bgCourierAddress || structuredCourierAddress || details.ddCourierAddress || details.fdrCourierAddress) || null,
                courierAddressJson,
                courierDeadline: (details[`${shorthand}CourierHours`] || details.bgCourierDays || details.ddCourierHours || details.fdrCourierHours) || null,
                status: 'PENDING',
                isActive: true,
                createdBy: userId,
            })
            .returning()
            .execute();

        // Create type-specific details
        await this.createInstrumentDetails(tx, instrument.id, mode, details);

        // Create status history entry
        await this.createStatusHistoryEntry(tx, instrument.id, mode, details, userId);

        this.logger.log(`Instrument created successfully: ${JSON.stringify(instrument)}`);
        return instrument;
    }

    private async createInstrumentDetails(tx: any, instrumentId: number, mode: string, details: any) {
        this.logger.log(`Creating instrument details: ${JSON.stringify(details)}`);
        switch (mode) {
            case 'DD':
                await tx.insert(instrumentDdDetails).values({
                    instrumentId,
                    ddDate: details.ddDate || null,
                    ddPurpose: details.ddPurpose || null,
                    ddNeeds: details.ddDeliverBy || null,
                    ddRemarks: details.ddRemarks || null,
                    ddPurposeReason: details.ddPurposeReason || null,
                    reqNo: details.reqNo || null,
                }).execute();
                break;

            case 'FDR':
                await tx.insert(instrumentFdrDetails).values({
                    instrumentId,
                    fdrDate: details.fdrDate || null,
                    fdrPurpose: details.fdrPurpose || null,
                    fdrExpiryDate: details.fdrExpiryDate || null,
                    fdrNeeds: details.fdrDeliverBy || null,
                    fdrRemark: details.fdrRemarks || null,
                }).execute();
                break;

            case 'BG':
                await tx.insert(instrumentBgDetails).values({
                    instrumentId,
                    bgDate: details.bgDate || null,
                    bgExpiryDate: details.bgExpiryDate || null,
                    bgClaim: details.bgClaimPeriod || null,
                    beneficiaryName: details.bgFavouring || null,
                    beneficiaryAddress: details.bgAddress || null,
                    bankName: details.bgBank || null,
                    bgBankAcc: details.bgBankAccountNo || null,
                    bgBankIfsc: details.bgBankIfsc || null,
                    bgBankAccName: details.bgBankAccountName || null,
                    bgPurpose: details.bgPurpose || null,
                    bgNeeds: details.bgNeededIn || null,
                    bgClientUser: details.bgClientUserEmail || null,
                    bgClientCp: details.bgClientCpEmail || null,
                    bgClientFin: details.bgClientFinanceEmail || null,
                    stampCharges: details.bgStampValue || null,
                    bgSoftCopy: details.bgFormatFiles?.[0] || null,
                    bgPo: details.bgPoFiles?.[0] || null,
                    uniqueCode: details.uniqueCode || null,
                    uniqueAdviceMessage: details.uniqueAdviceMessage || null,
                    tlApprovalStatus: 'PENDING',
                }).execute();
                break;

            case 'CHEQUE':
                await tx.insert(instrumentChequeDetails).values({
                    instrumentId,
                    chequeDate: details.chequeDate || null,
                    bankName: details.chequeAccount || null,
                    chequeReason: details.chequePurpose || null,
                    chequeNeeds: details.chequeNeededIn || null,
                    handoverTo: details.chequeHandoverTo || null,
                    deliveryMethod: details.chequeDeliveryMethod || null,
                    paymentAgainst: details.paymentAgainst || null,
                    purchaseOrderId: details.purchaseOrderId ?? null,
                    vendorWorkOrderId: details.vendorWorkOrderId ?? null,
                }).execute();
                break;

            case 'BANK_TRANSFER':
                await tx.insert(instrumentTransferDetails).values({
                    instrumentId,
                    accountName: details.btAccountName || null,
                    accountNumber: details.btAccountNo || null,
                    ifsc: details.btIfsc || null,
                    paymentMethod: 'Bank Transfer'
                }).execute();
                break;

            case 'PORTAL':
                await tx.insert(instrumentTransferDetails).values({
                    instrumentId,
                    portalName: details.portalName || null,
                    isNetbanking: details.portalNetBanking || null,
                    isDebit: details.portalDebitCard || null,
                    paymentMethod: 'Portal Payment'
                }).execute();
                break;

            case 'SURETY_BOND':
                await tx.insert(instrumentSuretyBondDetails).values({
                    instrumentId,
                    applicationNo: details.applicationNo ?? null,
                    bondNo: details.bondNo ?? null,
                    bondType: details.bondType,
                    paymentLink: details.bondType === 'ONLINE' ? (details.paymentLink ?? null) : null,
                    totalCharges: String(details.totalCharges),
                    stampCharges: details.stampCharges != null ? String(details.stampCharges) : null,
                    premiumCharges: details.premiumCharges != null ? String(details.premiumCharges) : null,
                    processingCharges: details.processingCharges != null ? String(details.processingCharges) : null,
                    bondDate: null,
                    bondStartDate: details.bondStartDate ?? null,
                    bondEndDate: details.bondEndDate ?? null,
                    bondValidity: details.bondValidity,
                    nbiDocument: details.nbiDocument ?? [],
                    indemnityAgreement: details.indemnityAgreement ?? [],
                    suretyAuthorizationLetter: details.suretyAuthorizationLetter ?? [],
                    suretyProposal: details.suretyProposal ?? [],
                    suretyBond: details.suretyBond ?? [],
                }).execute();
                break;
        }
        this.logger.log(`Instrument details created successfully: ${mode} - Instrument ID: ${instrumentId}`);
    }

    /**
     * Auto-create Cheque entry from DD/FDR data
     * Maps DD/FDR fields to Cheque fields and creates a new Cheque instrument
     */
    private async autoCreateChequeFromDdFdr(
        tx: any,
        ddFdrRequest: any,
        ddFdrInstrument: any,
        userId?: number
    ) {
        this.logger.log(`Auto-creating Cheque from DD/FDR: ${ddFdrInstrument.id}`);

        const today = new Date().toISOString().split('T')[0];

        const [chequeInstrument] = await tx
            .insert(paymentInstruments)
            .values({
                requestId: ddFdrRequest.id,
                instrumentType: 'Cheque',
                purpose: ddFdrInstrument.purpose,
                amount: ddFdrInstrument.amount,
                favouring: ddFdrInstrument.favouring,
                payableAt: ddFdrInstrument.payableAt,
                issueDate: today,
                courierDeadline: ddFdrInstrument.courierDeadline,
                courierAddress: ddFdrInstrument.courierAddress,
                status: 'PENDING',
                isActive: true,
                createdBy: userId,
            })
            .returning()
            .execute();

        await tx
            .insert(instrumentChequeDetails)
            .values({
                instrumentId: chequeInstrument.id,
                chequeDate: today,
                chequeReason: ddFdrInstrument.instrumentType,
                chequeNeeds: 3, // Default to 3 hrs for auto-created Cheque
                linkedDdId: ddFdrInstrument.instrumentType === 'DD' ? ddFdrInstrument.id : null,
                linkedFdrId: ddFdrInstrument.instrumentType === 'FDR' ? ddFdrInstrument.id : null,
            })
            .execute();

        await tx
            .insert(instrumentTransferDetails)
            .values({
                instrumentId: chequeInstrument.id,
                accountName: 'AU_9589',
                accountNumber: 'AU_9589',
                paymentMethod: 'Default Account'
            })
            .execute();

        // Create status history entry for auto-created Cheque
        await this.createStatusHistoryEntry(tx, chequeInstrument.id, 'CHEQUE', ddFdrInstrument, userId);

        this.logger.log(`Auto-created Cheque: ${chequeInstrument.id} from DD/FDR: ${ddFdrInstrument.id}`);
        return chequeInstrument;
    }

    /**
     * Auto-create project payment request in project_payment_requests table (projectId = NULL)
     * for Pay on Portal / Bank Transfer modes
     */
    private async autoCreateProjectPaymentRequest(
        tx: any,
        paymentRequest: any,
        instrument: any,
        mode: string,
        userId?: number
    ): Promise<any> {
        const amount = Number(paymentRequest.amountRequired ?? 0);
        if (!(amount > 0)) {
            this.logger.warn(`Skipping auto-created project payment request for payment request ${paymentRequest.id}: amount is ${paymentRequest.amountRequired ?? '0'}`);
            return null;
        }

        this.logger.log(`Auto-creating project payment request from ${mode} payment request: ${paymentRequest.id}`);

        const [transferDetail] = await tx
            .select()
            .from(instrumentTransferDetails)
            .where(eq(instrumentTransferDetails.instrumentId, instrument.id))
            .limit(1);

        const purpose = paymentRequest.purpose || 'Other Payment';
        const requestNo = await this.generateProjectPaymentRequestNo();
        const projectName = paymentRequest.projectName || 'Tender';

        if (mode === 'PORTAL') {
            const makerRequestBody: any = {
                projectId: null,
                requestNo,
                amount: paymentRequest.amountRequired || '0',
                paymentAgainst: purpose,
                paymentMode: mode,
                portalLink: transferDetail?.portalName || null,
                billFiles: [],
                remark: `Auto-created from PORTAL Module, for ${projectName} - ${purpose}`,
                requestedBy: userId || 0,
            };
            const makerRequest = await this.paymentRequestService.create(makerRequestBody, userId || 0);
            await this.linkMakerRequestToInstrument(tx, instrument.id, makerRequest?.id);
            this.logger.log(`Auto-created project payment request: ${makerRequest.requestNo} for payment request ${paymentRequest.id}`);
            return makerRequest;
        }

        if (mode === 'BANK_TRANSFER') {
            const makerRequestBody: any = {
                projectId: null,
                requestNo,
                partyName: transferDetail?.accountName || instrument.favouring || 'Unknown',
                accountNumber: transferDetail?.accountNumber || null,
                ifsc: transferDetail?.ifsc || null,
                amount: paymentRequest.amountRequired || '0',
                fromAccount: 'AU_9589',
                paymentAgainst: purpose,
                paymentMode: mode,
                billFiles: [],
                remark: `Auto-created from BANK_TRANSFER Module, for ${projectName} - ${purpose}`,
                requestedBy: userId || 0,
            };
            const makerRequest = await this.paymentRequestService.create(makerRequestBody, userId || 0);
            await this.linkMakerRequestToInstrument(tx, instrument.id, makerRequest?.id);
            this.logger.log(`Auto-created project payment request: ${makerRequest.requestNo} for payment request ${paymentRequest.id}`);
            return makerRequest;
        }

        return null;
    }

    /**
     * Auto-create the Surety Bond maker requests when an EMD Surety Bond
     * payment request is created.
     *
     * Makers created (in order), amount = bond total charges:
     *   1. BANK_TRANSFER: AU_9589 -> AU_5242 beneficiary
     *   2. PORTAL:        AU_5242 -> the payment link entered on the SB form
     *
     * Ids are stored comma-separated in payment_instruments.maker_request_id
     * ("id1,id2"). On partial failure any makers created in this run are
     * removed.
     */
    private async autoCreateSuretyBondMakerRequest(
        tx: any,
        paymentRequest: any,
        instrument: any,
        details: any,
        tender: any,
        userId?: number
    ): Promise<any> {
        const amount = Number(details?.totalCharges ?? 0);
        if (!(amount > 0)) {
            this.logger.warn(
                `Skipping auto-created maker request for surety bond payment request ${paymentRequest.id}: total charges is ${details?.totalCharges ?? '0'}`
            );
            return null;
        }

        const [beneficiary] = await this.db
            .select()
            .from(beneficiaries)
            .where(eq(beneficiaries.accountNumber, '2502245699295242'))
            .limit(1);

        if (!beneficiary) {
            this.logger.warn(
                `Skipping auto-created maker requests for surety bond payment request ${paymentRequest.id}: AU_5242 beneficiary not found`
            );
            return null;
        }

        const tenderName = tender?.tenderName || paymentRequest.projectName || 'Tender';
        const tenderNo = tender?.tenderNo || paymentRequest.tenderNo || 'NA';
        const portalLink = typeof details?.paymentLink === 'string' ? details.paymentLink.trim() : '';
        const createdIds: number[] = [];

        try {
            // 1. AU_9589 -> AU_5242 beneficiary, bond total charges
            const transferRequestNo = await this.generateProjectPaymentRequestNo();
            const transferMaker = await this.paymentRequestService.create(
                {
                    projectId: null,
                    requestNo: transferRequestNo,
                    amount: amount.toString(),
                    paymentAgainst: 'AU_9589',
                    paymentMode: 'BANK_TRANSFER',
                    beneficiaryId: beneficiary.id,
                    partyName: beneficiary.name,
                    accountNumber: beneficiary.accountNumber,
                    bankName: beneficiary.bankName,
                    ifsc: beneficiary.ifsc,
                    billFiles: [],
                    remark: `Auto Maker Request for Surety Bond for ${tenderName} (${tenderNo}) — AU_9589 → AU_5242`,
                    requestedBy: userId || 0,
                },
                userId || 0
            );
            createdIds.push(transferMaker.id);

            // 2. AU_5242 -> payment link entered on the SB request form
            const portalRequestNo = await this.generateProjectPaymentRequestNo();
            const portalMaker = await this.paymentRequestService.create(
                {
                    projectId: null,
                    requestNo: portalRequestNo,
                    amount: amount.toString(),
                    paymentAgainst: 'AU_5242',
                    paymentMode: 'PORTAL',
                    portalLink: portalLink || null,
                    billFiles: [],
                    remark: `Auto Maker Request for Surety Bond for ${tenderName} (${tenderNo}) — portal payment AU_5242`,
                    requestedBy: userId || 0,
                },
                userId || 0
            );
            createdIds.push(portalMaker.id);

            await tx
                .update(paymentInstruments)
                .set({ makerRequestId: createdIds.join(','), updatedAt: new Date() })
                .where(eq(paymentInstruments.id, instrument.id));

            this.logger.log(
                `Auto-created maker requests [${createdIds.join(',')}] for surety bond payment request ${paymentRequest.id}`
            );
            return portalMaker;
        } catch (error) {
            if (createdIds.length > 0) {
                try {
                    await this.db
                        .delete(opsPaymentRequests)
                        .where(inArray(opsPaymentRequests.id, createdIds));
                } catch (cleanupError) {
                    this.logger.error(
                        `Surety bond maker request cleanup failed for payment request ${paymentRequest.id}: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`
                    );
                }
            }
            throw error;
        }
    }

    async getSuretyBondDocuments(instrumentId: number) {
        const [row] = await this.db
            .select({
                instrumentId: paymentInstruments.id,
                requestId: paymentInstruments.requestId,
                amount: paymentInstruments.amount,
                status: paymentInstruments.status,
                action: paymentInstruments.action,
                issueDate: paymentInstruments.issueDate,
                expiryDate: paymentInstruments.expiryDate,
                applicationNo: instrumentSuretyBondDetails.applicationNo,
                bondNo: instrumentSuretyBondDetails.bondNo,
                bondType: instrumentSuretyBondDetails.bondType,
                bondStartDate: instrumentSuretyBondDetails.bondStartDate,
                bondEndDate: instrumentSuretyBondDetails.bondEndDate,
                bondValidity: instrumentSuretyBondDetails.bondValidity,
                indemnityAgreement: instrumentSuretyBondDetails.indemnityAgreement,
                suretyAuthorizationLetter: instrumentSuretyBondDetails.suretyAuthorizationLetter,
                suretyProposal: instrumentSuretyBondDetails.suretyProposal,
                suretyBond: instrumentSuretyBondDetails.suretyBond,
            })
            .from(paymentInstruments)
            .leftJoin(
                instrumentSuretyBondDetails,
                eq(instrumentSuretyBondDetails.instrumentId, paymentInstruments.id),
            )
            .where(
                and(
                    eq(paymentInstruments.id, instrumentId),
                    eq(paymentInstruments.instrumentType, 'Surety Bond'),
                ),
            )
            .limit(1);

        if (!row) {
            throw new NotFoundException(`Surety Bond instrument ${instrumentId} not found`);
        }

        return {
            ...row,
            amount: row.amount != null ? Number(row.amount) : null,
            bondValidity: row.bondValidity != null ? Number(row.bondValidity) : null,
            indemnityAgreement: row.indemnityAgreement ?? [],
            suretyAuthorizationLetter: row.suretyAuthorizationLetter ?? [],
            suretyProposal: row.suretyProposal ?? [],
            suretyBond: row.suretyBond ?? [],
        };
    }

    async updateSuretyBondDocuments(instrumentId: number, body: Record<string, any>) {
        const [instrument] = await this.db
            .select({
                id: paymentInstruments.id,
                instrumentType: paymentInstruments.instrumentType,
                status: paymentInstruments.status,
            })
            .from(paymentInstruments)
            .where(eq(paymentInstruments.id, instrumentId))
            .limit(1);

        if (!instrument || instrument.instrumentType !== 'Surety Bond') {
            throw new NotFoundException(`Surety Bond instrument ${instrumentId} not found`);
        }

        if (instrument.status !== 'ACCOUNTS_FORM_ACCEPTED' && instrument.status !== 'BOND_CREATED') {
            throw new BadRequestException('Accounts form must be accepted before uploading documents');
        }

        const toText = (value: unknown): string | null => {
            const text = typeof value === 'string' ? value.trim() : '';
            return text.length > 0 ? text : null;
        };
        const toDate = (value: unknown): string | null => {
            const text = typeof value === 'string' ? value.trim() : '';
            if (!/^\d{4}-\d{2}-\d{2}/.test(text)) return null;
            return text.slice(0, 10);
        };
        const toPathArray = (value: unknown): string[] => {
            if (!Array.isArray(value)) return [];
            return value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0);
        };

        const applicationNo = toText(body?.applicationNo);
        if (!applicationNo) {
            throw new BadRequestException('Application No. is required');
        }

        const bondNo = toText(body?.bondNo);
        if (!bondNo) {
            throw new BadRequestException('Bond No. is required');
        }

        const bondStartDate = toDate(body?.bondStartDate);
        if (!bondStartDate) {
            throw new BadRequestException('Bond Start Date is required');
        }

        const bondEndDate = toDate(body?.bondEndDate);
        if (!bondEndDate) {
            throw new BadRequestException('Bond End Date is required');
        }

        if (bondEndDate < bondStartDate) {
            throw new BadRequestException('Bond End Date cannot be before Bond Start Date');
        }

        const suretyBond = toPathArray(body?.suretyBond);
        if (suretyBond.length === 0) {
            throw new BadRequestException('Surety Bond Copy is required');
        }

        await this.db.transaction(async (tx) => {
            const [existing] = await tx
                .select({ id: instrumentSuretyBondDetails.id })
                .from(instrumentSuretyBondDetails)
                .where(eq(instrumentSuretyBondDetails.instrumentId, instrumentId))
                .limit(1);

            const detailsValues = {
                applicationNo,
                bondNo,
                bondStartDate,
                bondEndDate,
                indemnityAgreement: toPathArray(body?.indemnityAgreement),
                suretyAuthorizationLetter: toPathArray(body?.suretyAuthorizationLetter),
                suretyProposal: toPathArray(body?.suretyProposal),
                suretyBond,
                updatedAt: new Date(),
            };

            if (existing) {
                await tx
                    .update(instrumentSuretyBondDetails)
                    .set(detailsValues)
                    .where(eq(instrumentSuretyBondDetails.instrumentId, instrumentId));
            } else {
                await tx.insert(instrumentSuretyBondDetails).values({
                    instrumentId,
                    bondType: body?.bondType === 'OFFLINE' ? 'OFFLINE' : 'ONLINE',
                    totalCharges: '0',
                    ...detailsValues,
                });
            }

            await tx
                .update(paymentInstruments)
                .set({
                    issueDate: bondStartDate,
                    expiryDate: bondEndDate,
                    status: 'BOND_CREATED',
                    action: 2,
                    updatedAt: new Date(),
                })
                .where(eq(paymentInstruments.id, instrumentId));
        });

        return this.getSuretyBondDocuments(instrumentId);
    }

    private async linkMakerRequestToInstrument(tx: any, instrumentId: number, makerRequestId?: number): Promise<void> {
        if (!makerRequestId) {
            return;
        }
        await tx
            .update(paymentInstruments)
            .set({ makerRequestId: String(makerRequestId), updatedAt: new Date() })
            .where(eq(paymentInstruments.id, instrumentId));
    }

    private async generateProjectPaymentRequestNo(): Promise<string> {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const from = month >= 4 ? year.toString().slice(-2) : (year - 1).toString().slice(-2);
        const to = ((parseInt(from) + 1) % 100).toString().padStart(2, '0');
        const fy = `${from}${to}`;

        const last = await this.db
            .select({ id: opsPaymentRequests.id, requestNo: opsPaymentRequests.requestNo })
            .from(opsPaymentRequests)
            .where(like(opsPaymentRequests.requestNo, `MR/${fy}/%`))
            .orderBy(desc(opsPaymentRequests.id))
            .limit(1);

        let next = 1;
        if (last[0]?.requestNo) {
            const match = last[0].requestNo.match(/(\d{4})$/);
            if (match) next = parseInt(match[1]) + 1;
        }

        return `MR/${fy}/${next.toString().padStart(4, '0')}`;
    }

    // ============================================================================
    // Update Helpers
    // ============================================================================

    private async updateInstrumentWithDetails(
        tx: any,
        instrumentId: number,
        mode: string,
        details: any
    ) {
        this.logger.log(`Updating instrument with details: ${mode} - Instrument ID: ${instrumentId}`);
    
        const normalizedMode = mode.toUpperCase().replace(' ', '_');
        let shorthand = normalizedMode.toLowerCase();
        
        if (normalizedMode === 'BANK_TRANSFER' || normalizedMode === 'BT') {
            shorthand = 'bt';
        } else if (normalizedMode === 'PORTAL' || normalizedMode === 'PORTAL_PAYMENT') {
            shorthand = 'portal';
        }

        // Update main instrument
        const instrumentUpdate: Record<string, any> = {
            purpose: (details[`${shorthand}Purpose`] || details.sbPurpose || details.btPurpose || details.portalPurpose || details.ddPurpose || details.fdrPurpose || details.bgPurpose || details.chequePurpose) || null,
            amount: (details[`${shorthand}Amount`] || details.sbAmount || details.amountRequired || details.btAmount || details.portalAmount || details.ddAmount || details.fdrAmount || details.bgAmount || details.chequeAmount)?.toString() || null,
            favouring: (details[`${shorthand}Favouring`] || details.btAccountName || details.portalName || details.bgFavouring || details.ddFavouring || details.fdrFavouring || details.chequeFavouring) || null,
            payableAt: (details[`${shorthand}PayableAt`] || details.bgAddress || details.ddPayableAt || details.fdrPayableAt || details.btPayableAt || details.portalPayableAt || details.chequePayableAt) || null,
            issueDate: (details[`${shorthand}Date`] || details.bondStartDate || details.bgDate || details.ddDate || details.fdrDate || details.btDate || details.portalDate || details.chequeDate) || null,
            expiryDate: (details[`${shorthand}ExpiryDate`] || details.bondEndDate || details.bgExpiryDate || details.fdrExpiryDate) || null,
            courierAddress: (
                details[`${shorthand}CourierAddress`] ||
                details.bgCourierAddress ||
                [
                    details[`${shorthand}CourierAddressLine1`] || details[`${shorthand}CourierAddrLine1`] || details.bgCourierAddrLine1,
                    details[`${shorthand}CourierAddressLine2`] || details[`${shorthand}CourierAddrLine2`] || details.bgCourierAddrLine2,
                    details[`${shorthand}CourierCity`] || details.bgCourierCity,
                    details[`${shorthand}CourierState`] || details.bgCourierState,
                    details[`${shorthand}CourierPincode`] || details.bgCourierPincode,
                ].filter(Boolean).join(', ') ||
                details.ddCourierAddress ||
                details.fdrCourierAddress
            ) || null,
            courierAddressJson: normalizedMode === 'DD' ? {
                name: details[`${shorthand}CourierName`] || null,
                phone: details[`${shorthand}CourierPhone`] || null,
                line1: details[`${shorthand}CourierAddressLine1`] || null,
                line2: details[`${shorthand}CourierAddressLine2`] || null,
                city: details[`${shorthand}CourierCity`] || null,
                state: details[`${shorthand}CourierState`] || null,
                pincode: details[`${shorthand}CourierPincode`] || null,
                org: details[`${shorthand}CourierOrg`] || null,
                empFrom: details[`${shorthand}CourierEmpFrom`] ?? null,
                delDate: details[`${shorthand}CourierDelDate`] || null,
                urgency: details[`${shorthand}CourierUrgency`] ?? null,
            } : (normalizedMode === 'FDR' || normalizedMode === 'BG') ? {
                org: details[`${shorthand}CourierOrg`] || details.bgCourierOrg || null,
                name: details[`${shorthand}CourierName`] || details.bgCourierName || null,
                phone: details[`${shorthand}CourierPhone`] || details.bgCourierPhone || null,
                line1: details[`${shorthand}CourierAddrLine1`] || details.bgCourierAddrLine1 || null,
                line2: details[`${shorthand}CourierAddrLine2`] || details.bgCourierAddrLine2 || null,
                city: details[`${shorthand}CourierCity`] || details.bgCourierCity || null,
                state: details[`${shorthand}CourierState`] || details.bgCourierState || null,
                pincode: details[`${shorthand}CourierPincode`] || details.bgCourierPincode || null,
                empFrom: details[`${shorthand}CourierEmpFrom`] ?? details.bgCourierEmpFrom ?? null,
                delDate: details[`${shorthand}CourierDelDate`] || details.bgCourierDelDate || null,
                urgency: details[`${shorthand}CourierUrgency`] ?? details.bgCourierUrgency ?? null,
                docs: details[`${shorthand}CourierDocs`] ?? details.bgCourierDocs ?? [],
            } : null,
            courierDeadline: (details[`${shorthand}CourierHours`] || details.bgCourierDays || details.ddCourierHours || details.fdrCourierHours) || null,
        };

        // The FDR request form no longer captures FDR Date / Courier Hours.
        // Avoid nulling values that were captured elsewhere (legacy rows / BI).
        if (normalizedMode === 'FDR') {
            if (!details.fdrDate) delete instrumentUpdate.issueDate;
            if (!details.fdrCourierHours) delete instrumentUpdate.courierDeadline;
        }

        // The tender DD form no longer captures courier hours; keep the previously
        // stored deadline instead of nulling it when editing an existing request.
        if (normalizedMode === 'DD' && details.ddCourierHours === undefined) {
            delete instrumentUpdate.courierDeadline;
        }

        await tx
            .update(paymentInstruments)
            .set(instrumentUpdate)
            .where(eq(paymentInstruments.id, instrumentId));

        // Update type-specific details
        await this.updateDetailTable(tx, instrumentId, mode, details);
    }

    private async updateDetailTable(
        tx: any,
        instrumentId: number,
        mode: string,
        details: any
    ) {
        this.logger.log(`Updating instrument details table: ${mode} - Instrument ID: ${instrumentId}`);
        const normalizedMode = mode.toUpperCase().replace(' ', '_');

        switch (normalizedMode) {
            case 'DD':
                await tx.update(instrumentDdDetails).set({
                    ddNo: details.ddNo || null,
                    ddDate: details.ddDate || null,
                    ddPurpose: details.ddPurpose || null,
                    ddNeeds: details.ddDeliverBy || null,
                    ddRemarks: details.ddRemarks || null,
                    ddPurposeReason: details.ddPurposeReason || null,
                    reqNo: details.reqNo || null,
                }).where(eq(instrumentDdDetails.instrumentId, instrumentId));
                break;

            case 'FDR': {
                // Only update keys actually present in the payload so an edit of
                // the request form does not wipe BI/Accounts-captured values.
                const fdrUpdate: Record<string, any> = {};
                if (details.fdrNo !== undefined) fdrUpdate.fdrNo = details.fdrNo || null;
                if (details.fdrDate !== undefined) fdrUpdate.fdrDate = details.fdrDate || null;
                if (details.fdrPurpose !== undefined) fdrUpdate.fdrPurpose = details.fdrPurpose || null;
                if (details.fdrExpiryDate !== undefined) fdrUpdate.fdrExpiryDate = details.fdrExpiryDate || null;
                if (details.fdrDeliverBy !== undefined) fdrUpdate.fdrNeeds = details.fdrDeliverBy || null;
                if (details.fdrRemarks !== undefined) fdrUpdate.fdrRemark = details.fdrRemarks || null;
                if (details.fdrSource !== undefined) fdrUpdate.fdrSource = details.fdrSource || null;
                if (Object.keys(fdrUpdate).length > 0) {
                    await tx.update(instrumentFdrDetails)
                        .set(fdrUpdate)
                        .where(eq(instrumentFdrDetails.instrumentId, instrumentId));
                }
                break;
            }

            case 'BG':
                await tx.update(instrumentBgDetails).set({
                    bgNo: details.bgNo || null,
                    bgDate: details.bgDate || null,
                    bgExpiryDate: details.bgExpiryDate || null,
                    bgClaim: details.bgClaimPeriod || null,
                    beneficiaryName: details.bgFavouring || null,
                    beneficiaryAddress: details.bgAddress || null,
                    bankName: details.bgBank || null,
                    bgBankAcc: details.bgBankAccountNo || null,
                    bgBankIfsc: details.bgBankIfsc || null,
                    bgBankAccName: details.bgBankAccountName || null,
                    bgPurpose: details.bgPurpose || null,
                    bgNeeds: details.bgNeededIn || null,
                    bgClientUser: details.bgClientUserEmail || null,
                    bgClientCp: details.bgClientCpEmail || null,
                    bgClientFin: details.bgClientFinanceEmail || null,
                    stampCharges: details.bgStampValue || null,
                    bgSoftCopy: details.bgFormatFiles?.[0] || null,
                    bgPo: details.bgPoFiles?.[0] || null,
                    uniqueCode: details.uniqueCode || null,
                    uniqueAdviceMessage: details.uniqueAdviceMessage || null,
                }).where(eq(instrumentBgDetails.instrumentId, instrumentId));
                break;

            case 'CHEQUE':
                await tx.update(instrumentChequeDetails).set({
                    chequeNo: details.chequeNo || null,
                    chequeDate: details.chequeDate || null,
                    bankName: details.chequeAccount || null,
                    chequeReason: details.chequePurpose || null,
                    chequeNeeds: details.chequeNeededIn || null,
                }).where(eq(instrumentChequeDetails.instrumentId, instrumentId));
                break;

            case 'BANK_TRANSFER':
            case 'BT':
                await tx.update(instrumentTransferDetails).set({
                    accountName: details.btAccountName || null,
                    accountNumber: details.btAccountNo || null,
                    ifsc: details.btIfsc || null,
                    reason: details.btPurpose || null,
                }).where(eq(instrumentTransferDetails.instrumentId, instrumentId));
                break;

            case 'PORTAL':
            case 'PORTAL_PAYMENT':
                await tx.update(instrumentTransferDetails).set({
                    portalName: details.portalName || null,
                    isNetbanking: details.portalNetBanking || null,
                    isDebit: details.portalDebitCard || null,
                    reason: details.portalPurpose || null,
                }).where(eq(instrumentTransferDetails.instrumentId, instrumentId));
                break;

            case 'SURETY_BOND':
                await tx.update(instrumentSuretyBondDetails).set({
                    applicationNo: details.applicationNo ?? null,
                    bondNo: details.bondNo ?? null,
                    bondType: details.bondType,
                    paymentLink: details.bondType === 'ONLINE' ? (details.paymentLink ?? null) : null,
                    totalCharges: String(details.totalCharges),
                    stampCharges: details.stampCharges != null ? String(details.stampCharges) : null,
                    premiumCharges: details.premiumCharges != null ? String(details.premiumCharges) : null,
                    processingCharges: details.processingCharges != null ? String(details.processingCharges) : null,
                    bondDate: null,
                    bondStartDate: details.bondStartDate ?? null,
                    bondEndDate: details.bondEndDate ?? null,
                    bondValidity: details.bondValidity,
                    nbiDocument: details.nbiDocument ?? [],
                    indemnityAgreement: details.indemnityAgreement ?? [],
                    suretyAuthorizationLetter: details.suretyAuthorizationLetter ?? [],
                    suretyProposal: details.suretyProposal ?? [],
                    suretyBond: details.suretyBond ?? [],
                    updatedAt: new Date(),
                }).where(eq(instrumentSuretyBondDetails.instrumentId, instrumentId));
                break;
        }
    }

    private async findById(requestId: number) {
        this.logger.log(`Finding payment request by ID: ${requestId}`);
        const [request] = await this.db
            .select()
            .from(paymentRequests)
            .where(eq(paymentRequests.id, requestId))
            .limit(1);

        if (!request) return null;

        const instruments = await this.db
            .select()
            .from(paymentInstruments)
            .where(and(
                eq(paymentInstruments.requestId, requestId),
                eq(paymentInstruments.isActive, true)
            ));

        return {
            ...request,
            instruments,
        };
    }

    private async createStatusHistoryEntry(
        tx: any,
        instrumentId: number,
        mode: string,
        formData: any,
        userId?: number
    ) {
        const toStatus = 'PENDING';
        
        let userName = '';
        let userRoleId = 0;
        
        if (userId) {
            const [user] = await tx
                .select({ name: users.name })
                .from(users)
                .where(eq(users.id, userId))
                .limit(1);
            
            if (user) {
                userName = user.name;
                userRoleId = user.roleId || 0;
            }
        }

        await tx.insert(instrumentStatusHistory).values({
            instrumentId,
            fromStatus: '',
            toStatus,
            fromAction: 0,
            toAction: 0,
            fromStage: 0,
            toStage: 0,
            formData,
            changedBy: userId || 0,
            changedByName: userName,
            changedByRole: String(userRoleId),
            ipAddress: '',
            userAgent: '',
        }).execute();
        
        this.logger.log(`Status history created for instrument ${instrumentId} with status ${toStatus}`);
    }

    async createRemark(
        requestId: number,
        dto: CreateMomRemarkDto,
        user: ValidatedUser,
    ) {
        const [remark] = await this.db
            .insert(paymentRequestMom)
            .values({
                requestId,
                instrumentId: dto.instrumentId ?? null,
                remark: dto.remark,
                addedBy: user.sub,
            })
            .returning();

        return {
            id: remark.id,
            requestId: remark.requestId,
            instrumentId: remark.instrumentId,
            remark: remark.remark,
            addedBy: remark.addedBy,
            createdAt: remark.createdAt ? remark.createdAt.toISOString() : '',
            updatedAt: remark.updatedAt ? remark.updatedAt.toISOString() : null,
        };
    }
}