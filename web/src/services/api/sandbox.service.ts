import { BaseApiService } from './base.service'

export type SandboxStatusState = 'disabled' | 'ok' | 'degraded' | 'down'

export interface SandboxStatusFailure {
    code: string
    message: string
    at: string
}

export interface SandboxStatus {
    status: SandboxStatusState
    message: string
    checkedAt: string
    stale: boolean
    connection: {
        enabled: boolean
        environment: string
        sandboxAuthOk: boolean
        irpAuthOk: boolean | null
        latencyMs: number | null
        tokenExpiresAt: string | null
        irpTokenExpiresAt: string | null
        ewaybillAuthOk?: boolean | null
        ewaybillTokenExpiresAt?: string | null
    }
    lastSuccessAt: string | null
    lastFailure: SandboxStatusFailure | null
}

export type EInvoiceState = 'not_generated' | 'pending' | 'generated' | 'cancelled' | 'failed'

export interface EInvoiceHistoryItem {
    id: number
    status: EInvoiceState
    irn: string | null
    ackNo: string | null
    ackDate: string | null
    generatedAt: string | null
    cancelledAt: string | null
}

export interface EInvoiceStatus {
    status: EInvoiceState
    saleInvoiceId: number
    irn: string | null
    ackNo: string | null
    ackDate: string | null
    generatedAt: string | null
    cancelledAt: string | null
    errorCode: string | null
    errorMessage: string | null
    cancelledHistory: EInvoiceHistoryItem[]
}

export interface EInvoicePdfGeneration {
    generated: boolean
    version?: string
    error?: string
}

export interface EInvoiceCancelResult extends EInvoiceStatus {
    pdfGeneration: EInvoicePdfGeneration
}

export interface EInvoiceGenerateResult {
    status: string
    dryRun: boolean
    record?: EInvoiceStatus
}

export type EwayBillSourceType = 'sale_invoice' | 'delivery_challan'
export type EwayBillState = 'not_generated' | 'pending' | 'generated' | 'cancelled' | 'failed'

export interface EwayBillHistoryItem {
    id: number
    status: EwayBillState
    ewayBillNo: string | null
    ewayBillDate: string | null
    generatedAt: string | null
    cancelledAt: string | null
}

export interface EwayBillSourceTransport {
    transporterName: string | null
    transporterGstin: string | null
    transporterPhone: string | null
    transporterAddress: string | null
    transportVia: string | null
    vehicleNumber: string | null
    lrNumber: string | null
    dispatchFromName: string | null
    dispatchFromAddress: string | null
    dispatchFromGst: string | null
}

export interface EwayBillStatus {
    status: EwayBillState
    sourceType: EwayBillSourceType
    sourceId: number
    projectId: number
    docType: 'INV' | 'CHL'
    docNumber: string
    docDate: string
    sourceTransport: EwayBillSourceTransport
    ewayBillNo: string | null
    ewayBillDate: string | null
    validUntil: string | null
    transportMode: string | null
    vehicleNumber: string | null
    transporterName: string | null
    distanceKm: number | null
    consignmentValue: number | null
    threshold: number
    thresholdRequired: boolean
    generatedAt: string | null
    cancelledAt: string | null
    errorCode: string | null
    errorMessage: string | null
    cancelledHistory: EwayBillHistoryItem[]
}

export interface EwayBillGenerateInput {
    transportMode?: '1' | '2' | '3' | '4'
    vehicleNumber?: string
    vehicleType?: 'R' | 'O'
    transporterGstin?: string
    transporterName?: string
    distanceKm?: number
    lrNumber?: string
    lrDate?: string
    overrideThreshold?: boolean
    subSupplyType?: string
    transactionType?: '1' | '2' | '3' | '4'
}

export interface EwayBillPdfGeneration {
    generated: boolean
    version?: string
    error?: string
}

export interface EwayBillGenerateResult {
    status: string
    dryRun: boolean
    record?: EwayBillStatus
}

export interface EwayBillCancelResult extends EwayBillStatus {
    pdfGeneration: EwayBillPdfGeneration
}

export interface EwayBillListRow {
    id: number
    sourceType: EwayBillSourceType
    sourceId: number
    projectId: number
    docType: string
    docNumber: string
    docDate: string
    buyerGstin: string | null
    status: EwayBillState
    ewayBillNo: string | null
    ewayBillDate: string | null
    validUntil: string | null
    generatedAt: string | null
    cancelledAt: string | null
    errorCode: string | null
    errorMessage: string | null
}

const ewayBillBasePath = (sourceType: EwayBillSourceType) =>
    sourceType === 'sale_invoice' ? 'sale-invoices' : 'delivery-challans'

class SandboxService extends BaseApiService {
    constructor() {
        super('/')
    }

    async getStatus(): Promise<SandboxStatus> {
        return this.get<SandboxStatus>('sandbox/status')
    }

    async getEInvoice(saleInvoiceId: number): Promise<EInvoiceStatus> {
        return this.get<EInvoiceStatus>(`sale-invoices/${saleInvoiceId}/einvoice`)
    }

    async generateEInvoice(
        saleInvoiceId: number,
        data?: { invoiceNumber?: string; invoiceDate?: string },
    ): Promise<EInvoiceGenerateResult> {
        return this.post<EInvoiceGenerateResult>(`sale-invoices/${saleInvoiceId}/einvoice`, data ?? {})
    }

    async cancelEInvoice(saleInvoiceId: number, reasonCode: '1' | '2' | '3' | '4', remark: string): Promise<EInvoiceCancelResult> {
        return this.post<EInvoiceCancelResult>(`sale-invoices/${saleInvoiceId}/einvoice/cancel`, { reasonCode, remark })
    }

    async getEInvoicePdf(saleInvoiceId: number): Promise<{ url: string; irn: string }> {
        return this.get<{ url: string; irn: string }>(`sale-invoices/${saleInvoiceId}/einvoice/pdf`)
    }

    async getEwayBill(sourceType: EwayBillSourceType, sourceId: number): Promise<EwayBillStatus> {
        return this.get<EwayBillStatus>(`${ewayBillBasePath(sourceType)}/${sourceId}/eway-bill`)
    }

    async generateEwayBill(
        sourceType: EwayBillSourceType,
        sourceId: number,
        data: EwayBillGenerateInput
    ): Promise<EwayBillGenerateResult> {
        return this.post<EwayBillGenerateResult>(
            `${ewayBillBasePath(sourceType)}/${sourceId}/eway-bill`,
            data
        )
    }

    async cancelEwayBill(
        sourceType: EwayBillSourceType,
        sourceId: number,
        data: { reasonCode: '1' | '2' | '3' | '4'; remark: string }
    ): Promise<EwayBillCancelResult> {
        return this.post<EwayBillCancelResult>(
            `${ewayBillBasePath(sourceType)}/${sourceId}/eway-bill/cancel`,
            data
        )
    }

    async listEwayBills(projectId: number): Promise<{ ewayBills: EwayBillListRow[] }> {
        return this.get<{ ewayBills: EwayBillListRow[] }>(`eway-bills?projectId=${projectId}`)
    }
}

export const sandboxService = new SandboxService()
