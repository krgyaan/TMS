import { randomUUID } from 'node:crypto';
import * as path from 'path';

const isProd = process.env.NODE_ENV === 'production';
const rootDir = isProd ? 'dist' : 'src';

const BG_BG_PREFIXED_TYPES = new Set([
    'bg',
    'bgEnvelopeSlip',
    'bgCoveringLetter',
    'bgPrefilledFormat',
    'bgAuthorizationLetter',
]);

const FDR_PREFIXED_TYPES = new Set([
    'fdrCoveringLetter',
    'fdrAuthorizationLetter',
    'fdrRequestLetter',
    'fdrForm',
    'fdrEnvelopeSlip',
]);

/**
 * PDF Generation Configuration
 */
export const PDF_CONFIG = {
    /**
     * Base directory for PDF templates
     */
    templatesBasePath: path.join(process.cwd(), rootDir, 'modules', 'pdf', 'templates'),

    /**
     * Puppeteer PDF generation options
     */
    puppeteerOptions: {
        format: 'A4' as const,
        printBackground: true,
        margin: {
            top: '20mm',
            right: '15mm',
            bottom: '20mm',
            left: '15mm',
        },
        preferCSSPageSize: false,
    },

    /**
     * Template type mappings
     * Maps template type identifiers to their template directories and file lists
     */
    templateTypes: {
        chqCret: {
            directory: 'dd', // DD and FDR use same templates
            templates: ['receiving'],
            storagePath: 'chqcreate',
            baseDir: 'bi-dashboard/chqcreate',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        bg: {
            directory: 'bg',
            templates: [
                'handover',
                'indicative',
                'indicative2',
                'undertaking',
                'sfms',
                'yes-authorisation',
                'set-off',
            ],
            storagePath: 'bgpdfs',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        bgEnvelopeSlip: {
            directory: 'bg',
            templates: ['envelope-slip'],
            storagePath: 'bgenvslip',
            baseDir: 'bi-dashboard/bank-guarantee/bgenvslip',
            landscape: true,
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        ddCancellation: {
            directory: 'dd',
            templates: ['dd-cancellation'],
            storagePath: 'ddcancel',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        reqExtLetter: {
            directory: 'letters',
            templates: ['req-ext-letter'],
            storagePath: 'reqext',
            baseDir: 'bi-dashboard/bank-guarantee/reqext',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        reqCancelLetter: {
            directory: 'letters',
            templates: ['req-cancel-letter'],
            storagePath: 'reqcancel',
            baseDir: 'bi-dashboard/bank-guarantee/reqcancel',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        bgCoveringLetter: {
            directory: 'letters',
            templates: ['bg-covering-letter'],
            storagePath: 'bgcovletter',
            baseDir: 'bi-dashboard/bank-guarantee/bgcovletter',
            margin: {
                top: '35mm',
                right: '12mm',
                bottom: '18mm',
                left: '12mm',
            },
        },
        bgPrefilledFormat: {
            directory: 'letters',
            templates: ['bg-prefilled-format'],
            storagePath: 'bgprefill',
            baseDir: 'bi-dashboard/bank-guarantee/bgprefill',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        bgAuthorizationLetter: {
            directory: 'letters',
            templates: ['bg-authorization-letter'],
            storagePath: 'bgauthletter',
            baseDir: 'bi-dashboard/bank-guarantee/bgauthletter',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        fdrCoveringLetter: {
            directory: 'letters',
            templates: ['fdr-covering-letter'],
            storagePath: 'fdrcovletter',
            baseDir: 'bi-dashboard/fdr/fdrcovletter',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        fdrAuthorizationLetter: {
            directory: 'letters',
            templates: ['fdr-authorization-letter'],
            storagePath: 'fdrauthletter',
            baseDir: 'bi-dashboard/fdr/fdrauthletter',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        fdrRequestLetter: {
            directory: 'letters',
            templates: ['fdr-request-letter'],
            storagePath: 'fdrreqletter',
            baseDir: 'bi-dashboard/fdr/fdrreqletter',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        fdrForm: {
            directory: 'forms',
            templates: ['fdr-form'],
            storagePath: 'fdrform',
            baseDir: 'bi-dashboard/fdr/fdrform',
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        fdrEnvelopeSlip: {
            directory: 'fdr',
            templates: ['envelope-slip'],
            storagePath: 'fdrenvslip',
            baseDir: 'bi-dashboard/fdr/fdrenvslip',
            landscape: true,
            margin: {
                top: '0mm',
                right: '0mm',
                bottom: '0mm',
                left: '0mm',
            },
        },
        ddFormat: {
            directory: 'dd',
            templates: ['dd-format'],
            storagePath: 'ddformat',
            paperSize: [0, 0, 900, 500], // Custom size: width=900pt, height=500pt
        },
        po: {
            directory: '.',
            templates: ['po-template'],
            storagePath: 'po',
            baseDir: 'operations/po',
            margin: {
                top: '10mm',
                right: '7.5mm',
                bottom: '10mm',
                left: '7.5mm',
            },
        },
        packagingList: {
            directory: '.',
            templates: ['packaging-list-template'],
            storagePath: 'ho-packaging-list',
            baseDir: 'shared/ho-packaging-list',
            margin: {
                top: '10mm',
                right: '7.5mm',
                bottom: '10mm',
                left: '7.5mm',
            },
        },
        vwo: {
            directory: '.',
            templates: ['vendor-wo-template'],
            storagePath: 'vwo',
            baseDir: 'operations/vwo',
            margin: {
                top: '10mm',
                right: '7.5mm',
                bottom: '10mm',
                left: '7.5mm',
            },
        },
        si: {
            directory: '.',
            templates: ['si-portrait'],
            storagePath: 'si',
            baseDir: 'operations/si',
            margin: {
                top: '8mm',
                right: '8mm',
                bottom: '8mm',
                left: '8mm',
            },
        },
        dc: {
            directory: '.',
            templates: ['dc-portrait'],
            storagePath: 'dc',
            baseDir: 'operations/dc',
            margin: {
                top: '8mm',
                right: '8mm',
                bottom: '8mm',
                left: '8mm',
            },
        },
        voucher: {
            directory: '.',
            templates: ['imprest-voucher'],
            storagePath: 'imprest-vouchers',
            baseDir: 'accounts/imprest-vouchers',
            margin: {
                top: '8mm',
                right: '8mm',
                bottom: '8mm',
                left: '8mm',
            },
        },
    },

    /**
     * Browser launch options for Puppeteer
     */
    browserOptions: {
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--disable-gpu',
        ],
    },
};

/**
 * Get template path for a specific template type and name
 */
export function getTemplatePath(templateType: string, templateName: string): string {
    const typeConfig = PDF_CONFIG.templateTypes[templateType as keyof typeof PDF_CONFIG.templateTypes];
    if (!typeConfig) {
        throw new Error(`Unknown template type: ${templateType}`);
    }

    return path.join(PDF_CONFIG.templatesBasePath, typeConfig.directory, `${templateName}.hbs`);
}

/**
 * Get storage path for a template type
 */
export function getStoragePath(templateType: string): string {
    const typeConfig = PDF_CONFIG.templateTypes[templateType as keyof typeof PDF_CONFIG.templateTypes];
    if (!typeConfig) {
        throw new Error(`Unknown template type: ${templateType}`);
    }
    return typeConfig.storagePath || templateType.toLowerCase();
}

/**
 * Get the directory (relative to uploads/) where a template type's PDFs are
 * stored. Defaults to tendering/payment-pdfs/<storagePath>; template types
 * with an explicit baseDir (po, vwo, chqcreate) live under their module dir.
 */
export function getOutputBaseDir(templateType: string): string {
    const typeConfig = PDF_CONFIG.templateTypes[templateType as keyof typeof PDF_CONFIG.templateTypes];
    if (!typeConfig) {
        throw new Error(`Unknown template type: ${templateType}`);
    }
    const storagePath = typeConfig.storagePath || templateType.toLowerCase();
    return (typeConfig as { baseDir?: string }).baseDir ?? path.posix.join('tendering', 'payment-pdfs', storagePath);
}

/**
 * Get paper size for a template type
 */
export function getPaperSize(templateType: string): string | { width: number; height: number } | undefined {
    const typeConfig = PDF_CONFIG.templateTypes[templateType as keyof typeof PDF_CONFIG.templateTypes];
    if (!typeConfig) {
        return undefined;
    }

    if ('paperSize' in typeConfig && Array.isArray(typeConfig.paperSize)) {
        // Custom paper size: [0, 0, width, height] in points
        const [, , width, height] = typeConfig.paperSize;
        return { width, height };
    }

    return undefined; // Use default A4
}

export function isLandscape(templateType: string): boolean {
    const typeConfig = PDF_CONFIG.templateTypes[templateType as keyof typeof PDF_CONFIG.templateTypes];
    return typeConfig && 'landscape' in typeConfig ? typeConfig.landscape === true : false;
}

/**
 * Get PDF margins for a template type
 * Returns template-specific margins if configured, otherwise returns default margins
 */
export function getPdfMargins(templateType: string): { top: string; right: string; bottom: string; left: string } {
    const typeConfig = PDF_CONFIG.templateTypes[templateType as keyof typeof PDF_CONFIG.templateTypes];
    if (!typeConfig) {
        return PDF_CONFIG.puppeteerOptions.margin;
    }

    if ('margin' in typeConfig && typeConfig.margin) {
        return typeConfig.margin;
    }

    return PDF_CONFIG.puppeteerOptions.margin;
}

/**
 * Get output path for a generated PDF
 */
export function getOutputPath(
    templateType: string,
    templateName: string,
    instrumentId?: number,
    suffix?: string
): string {
    const s = suffix ?? randomUUID();
    const storagePath = getStoragePath(templateType);

    let fileName: string;
    if (BG_BG_PREFIXED_TYPES.has(templateType) && instrumentId) {
        fileName = `bg_${instrumentId}_${templateName}_${s}.pdf`;
    } else if (FDR_PREFIXED_TYPES.has(templateType) && instrumentId) {
        fileName = `fdr_${instrumentId}_${templateName}_${s}.pdf`;
    } else {
        const prefix = storagePath;
        fileName = `${prefix}_${templateName}_${s}.pdf`;
    }

    return path.join(process.cwd(), 'uploads', getOutputBaseDir(templateType), fileName);
}

/**
 * Get relative path for database storage
 */
export function getRelativePath(
    templateType: string,
    templateName: string,
    instrumentId?: number,
    suffix?: string
): string {
    const s = suffix ?? randomUUID();
    const storagePath = getStoragePath(templateType);

    let fileName: string;
    if (BG_BG_PREFIXED_TYPES.has(templateType) && instrumentId) {
        fileName = `bg_${instrumentId}_${templateName}_${s}.pdf`;
    } else if (FDR_PREFIXED_TYPES.has(templateType) && instrumentId) {
        fileName = `fdr_${instrumentId}_${templateName}_${s}.pdf`;
    } else {
        const prefix = storagePath;
        fileName = `${prefix}_${templateName}_${s}.pdf`;
    }

    return path.posix.join(getOutputBaseDir(templateType), fileName);
}
