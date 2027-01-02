import { AppLogger } from '@/logger/app-logger.service';
import { PaymentRequestsCommandService } from '@/modules/tendering/payment-requests/services/payment-requests.command.service';
import type { DbInstance } from '@db';
import { DRIZZLE } from '@db/database.module';
import { projects } from '@db/schemas/master/projects.schema';
import { woAcceptance, woAmendments, woBasicDetails, woContacts, woDetails, woDetailsHistory } from '@db/schemas/operations';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { WoAcceptanceDecisionDto } from './dto/wo-acceptance.dto';
import { PbgBgDetailsSchema } from './dto/pbg-bg-details.schema';
import { recomputeWorkflowStage } from './helpers/workflow-stage.helper';

@Injectable()
export class WoAcceptanceService {
  private readonly logger;

  constructor(
    private readonly appLogger: AppLogger,
    @Inject(DRIZZLE) private readonly db: DbInstance,
    private readonly paymentRequestsCommandService: PaymentRequestsCommandService,
  ) {
    this.logger = this.appLogger.withContext(WoAcceptanceService.name);
  }

  async getAcceptanceDetails(woDetailId: number) {
    const [detail] = await this.db
      .select({
        id: woDetails.id,
        woBasicDetailId: woDetails.woBasicDetailId,
        projectName: woBasicDetails.projectName,
        woNumber: woBasicDetails.woNumber,
        projectCode: woBasicDetails.projectCode,
        clientName: woBasicDetails.projectName,
        status: woDetails.status,
      })
      .from(woDetails)
      .leftJoin(woBasicDetails, eq(woDetails.woBasicDetailId, woBasicDetails.id))
      .where(eq(woDetails.id, woDetailId))
      .limit(1);

    if (!detail) {
      throw new NotFoundException(`WO Detail with ID ${woDetailId} not found`);
    }

    const [acceptance] = await this.db
      .select()
      .from(woAcceptance)
      .where(eq(woAcceptance.woDetailId, woDetailId))
      .limit(1);

    const contacts = await this.db
      .select()
      .from(woContacts)
      .where(eq(woContacts.woBasicDetailId, detail.woBasicDetailId));

    const oeAmendments = await this.db
      .select()
      .from(woAmendments)
      .where(
        and(
          eq(woAmendments.woDetailId, woDetailId),
          eq(woAmendments.createdByRole, 'OE')
        )
      )
      .orderBy(desc(woAmendments.createdAt));

    return {
      detail,
      acceptance: acceptance ?? null,
      contacts,
      oeAmendments,
    };
  }

  async processDecision(woDetailId: number, data: WoAcceptanceDecisionDto, userId: number) {
    const { decision, remarks, amendments, initiateFollowUp, oeSiteVisitId, oeDocsPrepId, signedWoFilePath } = data;

    const [acceptance] = await this.db
      .select()
      .from(woAcceptance)
      .where(eq(woAcceptance.woDetailId, woDetailId))
      .limit(1);

    if (!acceptance) {
      throw new NotFoundException(`Acceptance record for WO Detail ${woDetailId} not found`);
    }

    const now = new Date();

    if (decision === 'amendment_needed') {
      const result = await this.handleAmendmentNeeded(woDetailId, acceptance.id, data, userId, now);
      await recomputeWorkflowStage(this.db, woDetailId);
      return result;
    } else if (decision === 'rejected') {
      const result = await this.handleRejected(woDetailId, acceptance.id, data, userId, now);
      await recomputeWorkflowStage(this.db, woDetailId);
      return result;
    } else {
      const result = await this.handleAccepted(woDetailId, acceptance.id, data, userId, now);
      await recomputeWorkflowStage(this.db, woDetailId);
      return result;
    }
  }

  private async handleAmendmentNeeded(woDetailId: number, acceptanceId: number, data: WoAcceptanceDecisionDto, userId: number, now: Date) {
    return await this.db.transaction(async (tx) => {
      // 1. Update Acceptance status
      await tx
        .update(woAcceptance)
        .set({
          decision: 'amendment_needed',
          decisionRemarks: data.remarks,
          status: 'awaiting_amendment',
          updatedAt: now,
          updatedBy: userId,
        })
        .where(eq(woAcceptance.id, acceptanceId));

      // 2. Create Bulk Amendments if provided
      if (data.amendments && data.amendments.length > 0) {
        // We use the service but pass the transaction if possible,
        // or just perform the inserts here for simplicity within tx.
        const amendmentInserts = data.amendments.map(a => ({
          woDetailId,
          createdByRole: 'TL' as const,
          pageNo: a.pageNo,
          clauseNo: a.clauseNo,
          currentStatement: a.currentStatement,
          correctedStatement: a.correctedStatement,
          status: 'submitted' as const, // TL amendments are pre-approved
          tlApproved: true,
          tlReviewedAt: now,
          createdAt: now,
          updatedAt: now,
          createdBy: userId,
        }));
        await tx.insert(woAmendments).values(amendmentInserts);
      }

      // 3. Initiate Follow-up if requested

      // 4. Keep the WO in the filled/acceptance flow so it stays visible in the
      // Amendment Needed tab while OE reworks it.
      await tx
        .update(woDetails)
        .set({
          updatedAt: now,
          updatedBy: userId,
        })
        .where(eq(woDetails.id, woDetailId));

      await tx.insert(woDetailsHistory).values({
        woDetailId,
        pageNo: null,
        action: 'wo_incomplete',
        statusAfter: 'wo_details_filled',
        remarks: data.remarks ?? null,
        actorId: userId,
      });

      return { message: 'WO marked for amendment' };
    });
  }

  private async handleRejected(woDetailId: number, acceptanceId: number, data: WoAcceptanceDecisionDto, userId: number, now: Date) {
    return await this.db.transaction(async (tx) => {
      await tx
        .update(woAcceptance)
        .set({
          decision: 'rejected',
          decisionRemarks: data.remarks,
          finalDecisionAt: now,
          status: 'rejected',
          updatedAt: now,
          updatedBy: userId,
        })
        .where(eq(woAcceptance.id, acceptanceId));

      // Send the WO back to Step 1 while preserving every filled value.
      await tx
        .update(woDetails)
        .set({
          status: 'in_progress',
          currentPage: 1,
          completedPages: [],
          skippedPages: [],
          completedAt: null,
          updatedAt: now,
          updatedBy: userId,
        })
        .where(eq(woDetails.id, woDetailId));

      await tx.insert(woDetailsHistory).values({
        woDetailId,
        pageNo: null,
        action: 'wo_rejected',
        statusAfter: 'in_progress',
        remarks: data.remarks ?? null,
        metadata: {
          currentPage: 1,
          completedPages: [],
          skippedPages: [],
        },
        actorId: userId,
      });

      return { message: 'WO rejected' };
    });
  }

  private async handleAccepted(woDetailId: number, acceptanceId: number, data: WoAcceptanceDecisionDto, userId: number, now: Date) {
    let createdBgInstrumentId: number | null = null;

    const result = await this.db.transaction(async (tx) => {
      // 1. Update Acceptance record
      await tx
        .update(woAcceptance)
        .set({
          decision: 'accepted',
          decisionRemarks: data.remarks,
          status: 'pending_signatures', // Next step
          acceptedAt: now,
          finalDecisionAt: now,
          signedWoFilePath: data.signedWoFilePath,
          signedWoUploadedAt: data.signedWoFilePath ? now : null,
          signedWoUploadedBy: data.signedWoFilePath ? userId : null,
          updatedAt: now,
          updatedBy: userId,
        })
        .where(eq(woAcceptance.id, acceptanceId));

      // 2. Update WO Basic Details (OE assignments)
      const detailUpdate: any = { updatedAt: now };
      if (data.oeSiteVisitId) {
        detailUpdate.oeSiteVisit = data.oeSiteVisitId;
        detailUpdate.oeSiteVisitAssignedAt = now;
        detailUpdate.oeSiteVisitAssignedBy = userId;
      }
      if (data.oeDocsPrepId) {
        detailUpdate.oeDocsPrep = data.oeDocsPrepId;
        detailUpdate.oeDocsPrepAssignedAt = now;
        detailUpdate.oeDocsPrepAssignedBy = userId;
      }

      const [woDetail] = await tx
        .select({
          woBasicDetailId: woDetails.woBasicDetailId,
          isPbgApplicable: woDetails.isPbgApplicable,
          pbgBgDetails: woDetails.pbgBgDetails,
          pbgBgId: woDetails.pbgBgId,
          projectName: woBasicDetails.projectName,
          woNumber: woBasicDetails.woNumber,
        })
        .from(woDetails)
        .leftJoin(woBasicDetails, eq(woDetails.woBasicDetailId, woBasicDetails.id))
        .where(eq(woDetails.id, woDetailId))
        .limit(1);

      if (woDetail) {
        await tx
          .update(woBasicDetails)
          .set(detailUpdate)
          .where(eq(woBasicDetails.id, woDetail.woBasicDetailId));

        // Make the project visible on the Project Dashboard only after acceptance.
        await tx
          .update(projects)
          .set({ dashboardStatus: 'active', updatedAt: now })
          .where(eq(projects.woBasicDetailId, woDetail.woBasicDetailId));

        // Create the BI bank guarantee only when the WO is accepted and PBG is applicable.
        // Skip when a BG was already linked (idempotent on retries / re-acceptance).
        if (woDetail.isPbgApplicable && !woDetail.pbgBgId) {
          const parsedDetails = PbgBgDetailsSchema.safeParse(woDetail.pbgBgDetails ?? {});
          if (!parsedDetails.success) {
            const reasons = parsedDetails.error.issues
              .map((issue) => `${issue.path.join('.') || 'pbgBgDetails'}: ${issue.message}`)
              .join('; ');
            throw new BadRequestException(
              `Cannot accept WO: PBG BG details are incomplete or invalid (${reasons})`,
            );
          }

          const [project] = await tx
            .select({
              id: projects.id,
              projectName: projects.projectName,
              poNo: projects.poNo,
            })
            .from(projects)
            .where(eq(projects.woBasicDetailId, woDetail.woBasicDetailId))
            .limit(1);

          if (!project) {
            throw new BadRequestException(
              'Cannot accept WO: linked project not found for PBG BG creation',
            );
          }

          const bgResults = await this.paymentRequestsCommandService.create(
            0,
            {
              type: 'Other Than Tender',
              tenderNo: project.poNo || woDetail.woNumber || '',
              tenderName: project.projectName || woDetail.projectName || '',
              projectId: project.id,
              EMD: {
                mode: 'BG',
                details: parsedDetails.data,
              },
            },
            userId,
            { tx, skipBackground: true },
          );

          const bgInstrumentId = bgResults?.[0]?.instrument?.id;
          if (!bgInstrumentId) {
            throw new BadRequestException('Cannot accept WO: failed to create PBG bank guarantee');
          }

          await tx
            .update(woDetails)
            .set({ pbgBgId: bgInstrumentId, updatedAt: now })
            .where(eq(woDetails.id, woDetailId));

          createdBgInstrumentId = bgInstrumentId;
        }
      }

      // 3. Apply Digital Signature
      await tx
        .update(woAcceptance)
        .set({
          tlSignedAt: now,
          tlSignedBy: userId,
          // tlSignatureFilePath would be set
        })
        .where(eq(woAcceptance.id, acceptanceId));

      await tx.insert(woDetailsHistory).values({
        woDetailId,
        pageNo: null,
        action: 'wo_accepted',
        statusAfter: 'wo_details_filled',
        remarks: data.remarks ?? null,
        actorId: userId,
      });

      // 4. Trigger Emails and Courier in background (non-blocking)
      // 4.1. Send SAP PO Follow-up Email
      // This would normally use a template and resolve recipients
      // 4.2. Create Courier Request
      // Fetch details for courier

      return { message: 'WO accepted successfully' };
    });

    if (createdBgInstrumentId) {
      void this.paymentRequestsCommandService.notifyBgCreated(createdBgInstrumentId);
    }

    return result;
  }
}
