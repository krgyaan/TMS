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
}

export const sandboxService = new SandboxService()
