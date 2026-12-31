import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, Optional } from "@nestjs/common";
import { and, asc, desc, eq, getTableColumns, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import {
    inventoryItemSpecifications,
    inventoryItems,
    itemTemplates,
    type InventoryItem,
    type InventoryItemRow,
} from "@db/schemas/accounts/inventory-items.schema";
import { teams } from "@db/schemas/master/teams.schema";
import { users } from "@db/schemas/auth/users.schema";
import { resolveConversion } from "./conversion-rules";
import {
    fieldIsVisible,
    findCatalogItem,
    getAllowedConversionPairs,
    getAllowedUnits,
    getDefaultHsn,
    getItemMainCategory,
    type CatalogCategory,
    type CatalogConversionPair,
    type CatalogItem,
} from "./item-catalog-mapper";
import { ItemCatalogService } from "./item-catalog.service";
import { generateTemplatedItemCode, generateTemplatedItemCodeResult } from "./item-code-generator";
import { validateCatalogItemValues } from "./item-catalog-validation";

type ListOptions = { teamId?: number; itemGroup?: string; category?: string; search?: string; page?: number; limit?: number; itemName?: string; unit?: string; isActive?: boolean };
type ItemInput = {
    teamId?: number | null;
    itemGroup?: string | null;
    category: string;
    modelNumber?: string | null;
    itemName: string;
    itemType?: string | null;
    makeBrand?: string | null;
    description?: string | null;
    specifications: Record<string, string>;
    unit: string;
    conversionUnit?: string | null;
    conversionFactor?: string | number | null;
    hsnCode?: string | null;
    isActive: boolean;
};
type ItemMasterResponse = InventoryItem & { createdByName: string; teamName?: string | null };
type ItemCodePreviewInput = { category: string; itemName: string; specifications: Record<string, string> };
type ItemCodeQueryDb = Pick<DbInstance, "select" | "execute">;
type SpecWriteDb = Pick<DbInstance, "delete" | "insert">;

const buildConversionSummary = (unit: string, conversionUnit: string | null | undefined): Record<string, string> =>
    conversionUnit ? { value: `${unit} -> ${conversionUnit}` } : {};

const parseNumericSpecValue = (value: string): string | null => {
    const trimmed = value.trim();
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? trimmed : null;
};

@Injectable()
export class InventoryItemsService {
    private readonly logger = new Logger(InventoryItemsService.name);

    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Optional() private readonly catalogService?: ItemCatalogService,
    ) {}

    private async getActiveCatalog(): Promise<CatalogCategory[]> {
        return this.catalogService ? this.catalogService.getCategories() : [];
    }

    private async resolveTeamIdForItem(
        category: string | null | undefined,
        itemName: string,
        explicitTeamId?: number | null,
        db: Pick<DbInstance, "select"> = this.db,
    ): Promise<number | null> {
        if (explicitTeamId !== undefined && explicitTeamId !== null) {
            await this.validateTeamId(explicitTeamId);
            return explicitTeamId;
        }
        if (!this.catalogService) return null;
        const group = await this.catalogService.getItemGroup(category, itemName);
        if (!group) return null;
        const [team] = await db
            .select({ id: teams.id })
            .from(teams)
            .where(eq(teams.name, group))
            .limit(1);
        return team?.id ?? null;
    }

    private async loadSpecificationsMap(
        itemIds: number[],
        db: Pick<DbInstance, "select"> = this.db,
    ): Promise<Map<number, Record<string, string>>> {
        const result = new Map<number, Record<string, string>>();
        if (!itemIds.length) return result;
        const rows = await db
            .select({
                itemId: inventoryItemSpecifications.itemId,
                specKey: inventoryItemSpecifications.specKey,
                specValue: inventoryItemSpecifications.specValue,
            })
            .from(inventoryItemSpecifications)
            .where(inArray(inventoryItemSpecifications.itemId, itemIds))
            .orderBy(asc(inventoryItemSpecifications.id));
        for (const row of rows) {
            const current = result.get(row.itemId) || {};
            current[row.specKey] = row.specValue;
            result.set(row.itemId, current);
        }
        return result;
    }

    private async hydrateItems<T extends InventoryItemRow & { createdByName: string }>(
        rows: T[],
        db: Pick<DbInstance, "select"> = this.db,
    ): Promise<ItemMasterResponse[]> {
        if (!rows.length) return [];
        const specsByItemId = await this.loadSpecificationsMap(rows.map(row => row.id), db);
        return rows.map(row => {
            const fallbackSpecs = (row as Partial<InventoryItem>).specifications;
            const specifications = specsByItemId.get(row.id) ?? fallbackSpecs ?? {};
            return {
                ...row,
                specifications,
                conversion: buildConversionSummary(row.unit, row.conversionUnit),
            };
        });
    }

    private async syncSpecifications(
        db: SpecWriteDb,
        itemId: number,
        specifications: Record<string, string>,
        catalogItem?: CatalogItem,
    ): Promise<void> {
        await db.delete(inventoryItemSpecifications).where(eq(inventoryItemSpecifications.itemId, itemId));
        const entries = Object.entries(specifications)
            .map(([key, value]) => [key.trim(), value.trim()] as const)
            .filter(([key, value]) => Boolean(key && value));
        if (!entries.length) return;
        const suffixByKey = new Map((catalogItem?.fields || []).map(field => [field.key, field.suffix ?? null]));
        await db.insert(inventoryItemSpecifications).values(
            entries.map(([specKey, specValue]) => ({
                itemId,
                specKey,
                specValue,
                numericValue: parseNumericSpecValue(specValue),
                unitSuffix: suffixByKey.get(specKey) ?? null,
            })),
        );
    }

    async findAll(options: ListOptions) {
        const page = Math.max(1, options.page || 1);
        const limit = Math.min(100, Math.max(1, options.limit || 25));
        const search = options.search?.trim();
        if (options.teamId !== undefined) await this.validateTeamId(options.teamId);
        const filters: SQL[] = [
            options.teamId === undefined ? undefined : eq(inventoryItems.teamId, options.teamId),
            options.itemGroup ? eq(inventoryItems.itemGroup, options.itemGroup) : undefined,
            options.category ? eq(inventoryItems.category, options.category) : undefined,
            isNull(inventoryItems.deletedAt),
            search ? or(
                ilike(inventoryItems.itemCode, `%${search}%`),
                ilike(inventoryItems.itemName, `%${search}%`),
                ilike(inventoryItems.category, `%${search}%`),
                ilike(inventoryItems.modelNumber, `%${search}%`),
                ilike(inventoryItems.itemType, `%${search}%`),
                ilike(inventoryItems.hsnCode, `%${search}%`),
                ilike(inventoryItems.makeBrand, `%${search}%`),
            ) : undefined,
            options.itemName ? eq(inventoryItems.itemName, options.itemName) : undefined,
            options.unit ? eq(inventoryItems.unit, options.unit) : undefined,
            options.isActive === undefined ? undefined : eq(inventoryItems.isActive, options.isActive),
        ].filter((filter): filter is SQL => Boolean(filter));
        const where = filters.length ? and(...filters) : undefined;
        const [rawData, count] = await Promise.all([
            this.db.select({
                ...getTableColumns(inventoryItems),
                createdByName: sql<string>`coalesce(${users.name}, '—')`,
                teamName: sql<string | null>`${teams.name}`,
            })
                .from(inventoryItems)
                .leftJoin(users, eq(inventoryItems.createdBy, users.id))
                .leftJoin(teams, eq(inventoryItems.teamId, teams.id))
                .where(where)
                .orderBy(desc(inventoryItems.createdAt))
                .limit(limit)
                .offset((page - 1) * limit),
            this.db.select({ count: sql<number>`count(*)` }).from(inventoryItems).where(where),
        ]);
        const data = await this.hydrateItems(rawData);
        const total = Number(count[0]?.count || 0);
        return { data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
    }

    /**
     * Minimal, read-only feed for line-item pickers (WO BOQ, RFQ, PO).
     * Only active, non-deleted items; fields are limited to what a picker
     * displays so this can be exposed without item-master module access.
     */
    async lookup(options: { search?: string; limit?: number } = {}) {
        const limit = Math.min(100, Math.max(1, options.limit && Number.isFinite(options.limit) ? Math.floor(options.limit) : 50));
        const search = options.search?.trim();
        const where = and(
            isNull(inventoryItems.deletedAt),
            eq(inventoryItems.isActive, true),
            search ? or(
                ilike(inventoryItems.itemCode, `%${search}%`),
                ilike(inventoryItems.itemName, `%${search}%`),
                ilike(inventoryItems.hsnCode, `%${search}%`),
            ) : undefined,
        );

        const data = await this.db
            .select({
                id: inventoryItems.id,
                itemCode: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
                unit: inventoryItems.unit,
                conversionUnit: inventoryItems.conversionUnit,
                unitOptions: itemTemplates.unitOptions,
                hsnCode: inventoryItems.hsnCode,
            })
            .from(inventoryItems)
            .leftJoin(
                itemTemplates,
                and(
                    eq(itemTemplates.category, inventoryItems.category),
                    eq(itemTemplates.itemName, inventoryItems.itemName),
                ),
            )
            .where(where)
            .orderBy(asc(inventoryItems.itemCode))
            .limit(limit);

        return { data };
    }

    async findById(id: number, db: Pick<DbInstance, "select"> = this.db): Promise<ItemMasterResponse> {
        const [item] = await db.select({
            ...getTableColumns(inventoryItems),
            createdByName: sql<string>`coalesce(${users.name}, '—')`,
            teamName: sql<string | null>`${teams.name}`,
        })
            .from(inventoryItems)
            .leftJoin(users, eq(inventoryItems.createdBy, users.id))
            .leftJoin(teams, eq(inventoryItems.teamId, teams.id))
            .where(and(eq(inventoryItems.id, id), isNull(inventoryItems.deletedAt)))
            .limit(1);
        if (!item) throw new NotFoundException(`Inventory item with ID ${id} not found`);
        const [hydrated] = await this.hydrateItems([item], db);
        return hydrated;
    }

    async previewItemCode({ category, itemName, specifications }: ItemCodePreviewInput) {
        const catalog = await this.getActiveCatalog();
        const catalogItem = findCatalogItem(category, itemName, catalog);
        if (!catalogItem) throw new BadRequestException(`Item "${itemName}" is not configured in category "${category}"`);
        if (catalogItem.pending) throw new BadRequestException(`${catalogItem.name} is pending finalization and cannot be created`);
        if (!catalogItem.codeTemplate) return { itemCode: null, message: "ITM sequence assigned on save" };
        const codeResult = generateTemplatedItemCodeResult(category, itemName, specifications, catalog);
        return { itemCode: codeResult.code ?? null, message: codeResult.code || codeResult.error || "Select all options to generate the code" };
    }

    async create(data: ItemInput, authenticatedUserId: number): Promise<ItemMasterResponse> {
        const catalog = await this.getActiveCatalog();
        const { teamId: requestedTeamId, ...itemData } = data;
        const catalogItem = findCatalogItem(itemData.category, itemData.itemName, catalog);
        if (catalogItem?.pending) throw new BadRequestException(`${catalogItem.name} is pending finalization and cannot be created`);
        if (!getAllowedUnits(itemData.category, itemData.itemName, itemData.specifications, catalog).some(unit => unit === itemData.unit)) throw new BadRequestException(`Unit ${itemData.unit} is not valid for ${itemData.itemName}`);
        const hsnCode = itemData.hsnCode?.trim() || getDefaultHsn(itemData.category, itemData.itemName, itemData.specifications, catalog) || null;
        if (!catalogItem?.hsnNotApplicable && !hsnCode) throw new BadRequestException("HSN code is required");
        if (hsnCode && !/^\d{4,8}$/.test(hsnCode)) throw new BadRequestException("HSN code must contain 4 to 8 digits");
        const validationError = validateCatalogItemValues(itemData.category, itemData.itemName, itemData.itemType, itemData.specifications, [], false, catalog);
        if (validationError) throw new BadRequestException(validationError);
        const cleanSpecifications = this.applicableSpecifications(itemData.category, itemData.itemName, itemData.specifications, catalog);
        const typeField = catalogItem?.fields.find(field => field.listColumn === "type");
        const resolvedItemType = typeField ? cleanSpecifications[typeField.key] || null : itemData.itemType?.trim() || null;

        const codeResult = catalogItem?.codeTemplate
            ? generateTemplatedItemCodeResult(itemData.category, itemData.itemName, cleanSpecifications, catalog)
            : undefined;
        if (catalogItem?.codeTemplate && !codeResult?.code) {
            throw new BadRequestException(codeResult?.error || "Select all code-forming options to generate the item code");
        }
        const generatedCode = codeResult?.code;
        const conversion = this.resolveItemConversion(
            itemData.unit,
            itemData.conversionUnit,
            itemData.conversionFactor,
            cleanSpecifications,
            getAllowedConversionPairs(itemData.category, itemData.itemName, cleanSpecifications, catalog),
        );
        const resolvedTeamId = await this.resolveTeamIdForItem(itemData.category, itemData.itemName, requestedTeamId);
        const itemCode = generatedCode || await this.nextItemCode();
        await this.ensureUnique({ ...itemData, specifications: cleanSpecifications }, itemCode, undefined, this.db, true);

        return this.db.transaction(async tx => {
            let inserted: { id: number } | undefined;
            try {
                [inserted] = await tx.insert(inventoryItems).values({
                    itemGroup: itemData.itemGroup ?? null,
                    teamId: resolvedTeamId,
                    category: itemData.category,
                    modelNumber: itemData.modelNumber?.trim() || null,
                    makeBrand: itemData.makeBrand?.trim() || null,
                    itemName: itemData.itemName,
                    itemType: resolvedItemType,
                    description: itemData.description?.trim() || null,
                    unit: itemData.unit,
                    conversionUnit: conversion.conversionUnit,
                    conversionFactor: conversion.conversionFactor,
                    hsnCode,
                    isActive: itemData.isActive,
                    createdBy: authenticatedUserId,
                    updatedBy: authenticatedUserId,
                    itemCode,
                }).returning({ id: inventoryItems.id });
            } catch (error) {
                if (this.isUniqueViolation(error)) throw new ConflictException(`Item code ${itemCode} already exists`);
                throw error;
            }
            if (!inserted) throw new Error("Unable to create inventory item");
            await this.syncSpecifications(tx, inserted.id, cleanSpecifications, catalogItem);
            return this.findById(inserted.id, tx);
        });
    }

    async update(id: number, data: Partial<ItemInput>, authenticatedUserId: number): Promise<ItemMasterResponse> {
        const catalog = await this.getActiveCatalog();
        return this.db.transaction(tx => this.updateInTransaction(tx, id, data, authenticatedUserId, catalog));
    }

    private async updateInTransaction(
        tx: Pick<DbInstance, "select" | "update" | "insert" | "delete" | "execute">,
        id: number,
        data: Partial<ItemInput>,
        authenticatedUserId: number,
        catalog: CatalogCategory[],
    ): Promise<ItemMasterResponse> {
        await tx.execute(sql`SELECT id FROM inventory_items WHERE id = ${id} AND deleted_at IS NULL FOR UPDATE`);
        const current = await this.findById(id, tx);
        const { teamId: _ignoredTeamId, ...itemData } = data;
        void _ignoredTeamId;
        const updatedValues = { ...current, ...itemData };
        const category = itemData.category || getItemMainCategory(current.itemName, current.category, catalog);
        let mergedSpecifications = { ...(current.specifications || {}), ...(itemData.specifications || {}) };
        const currentCategory = getItemMainCategory(current.itemName, current.category, catalog);
        const currentCatalogItem = findCatalogItem(currentCategory, current.itemName, catalog);
        const currentTypeFieldForMerge = currentCatalogItem?.fields.find(field => field.listColumn === "type");
        if (currentTypeFieldForMerge && current.itemType && !mergedSpecifications[currentTypeFieldForMerge.key]) {
            mergedSpecifications = { ...mergedSpecifications, [currentTypeFieldForMerge.key]: current.itemType };
        }
        const targetCatalogItem = findCatalogItem(category, updatedValues.itemName, catalog);
        const specifications = this.applicableSpecifications(category, updatedValues.itemName, mergedSpecifications, catalog);
        const targetTypeField = targetCatalogItem?.fields.find(field => field.listColumn === "type");
        const resolvedItemType = targetTypeField ? specifications[targetTypeField.key] || null : updatedValues.itemType;
        if (targetCatalogItem && itemData.specifications) {
            const invalidHiddenField = targetCatalogItem.fields.find(field => itemData.specifications?.[field.key]?.trim() && !fieldIsVisible(mergedSpecifications, field));
            if (invalidHiddenField) throw new BadRequestException(`${invalidHiddenField.label} is not available for the selected options`);
        }
        const currentTypeField = currentCatalogItem?.fields.find(field => field.listColumn === "type");
        const currentSpecificationsForCode = { ...(current.specifications || {}), ...(currentTypeField && current.itemType && !current.specifications?.[currentTypeField.key] ? { [currentTypeField.key]: current.itemType } : {}) };
        const codeIsCatalogGenerated = Boolean(currentCatalogItem?.codeTemplate && current.itemCode === generateTemplatedItemCode(currentCategory, current.itemName, currentSpecificationsForCode, catalog));
        let nextItemCode = current.itemCode;

        const codeKeys = new Set([
            ...[currentCatalogItem?.codeTemplate, targetCatalogItem?.codeTemplate].filter((template): template is string => Boolean(template))
                .flatMap(template => [...template.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(match => match[1])),
        ]);
        const changedCodeField = itemData.category !== undefined && itemData.category !== current.category
            || itemData.itemName !== undefined && itemData.itemName !== current.itemName
            || [...codeKeys].some(key => specifications[key] !== currentSpecificationsForCode[key]);
        if (changedCodeField && targetCatalogItem?.codeTemplate) {
            const nextCodeResult = generateTemplatedItemCodeResult(category, updatedValues.itemName, specifications, catalog);
            if (!nextCodeResult.code) {
                throw new BadRequestException(nextCodeResult.error || "Select valid values for all code-forming fields");
            }
            nextItemCode = nextCodeResult.code;
        } else if (changedCodeField && codeIsCatalogGenerated) {
            nextItemCode = await this.nextItemCode();
        }

        if (itemData.category !== undefined || itemData.itemName !== undefined || itemData.specifications !== undefined) {
            const validationError = validateCatalogItemValues(
                category,
                updatedValues.itemName,
                resolvedItemType,
                specifications,
                Object.keys(current.specifications || {}),
                !codeIsCatalogGenerated && !changedCodeField,
                catalog,
            );
            if (validationError) throw new BadRequestException(validationError);
        }
        if (((itemData.unit !== undefined && itemData.unit !== current.unit) || changedCodeField)
            && !getAllowedUnits(category, updatedValues.itemName, specifications, catalog).some(unit => unit === updatedValues.unit)) {
            throw new BadRequestException(`Unit ${itemData.unit} is not valid for ${updatedValues.itemName}`);
        }
        const hsnCode = itemData.hsnCode === undefined ? current.hsnCode : itemData.hsnCode?.trim() || null;
        if (itemData.hsnCode !== undefined && !targetCatalogItem?.hsnNotApplicable && !hsnCode) throw new BadRequestException("HSN code is required");
        if (hsnCode && !/^\d{4,8}$/.test(hsnCode)) throw new BadRequestException("HSN code must contain 4 to 8 digits");

        const uniquenessData = { ...updatedValues, category, specifications };
        if (nextItemCode !== current.itemCode) await this.assertItemCodeAvailable(nextItemCode, id, tx);
        await this.ensureUnique(uniquenessData, nextItemCode, id, tx, true);
        const conversion = this.resolveItemConversion(
            updatedValues.unit,
            updatedValues.conversionUnit,
            updatedValues.conversionFactor,
            specifications,
            getAllowedConversionPairs(category, updatedValues.itemName, specifications, catalog),
        );
        const shouldResolveTeamId = data.teamId !== undefined
            || current.teamId === null
            || (itemData.category !== undefined && itemData.category !== current.category)
            || (itemData.itemName !== undefined && itemData.itemName !== current.itemName);
        const resolvedTeamId = shouldResolveTeamId
            ? await this.resolveTeamIdForItem(updatedValues.category ?? category, updatedValues.itemName, data.teamId, tx)
            : undefined;
        const values = {
            itemName: updatedValues.itemName,
            itemType: resolvedItemType,
            category: updatedValues.category ?? null,
            modelNumber: updatedValues.modelNumber?.trim() || null,
            makeBrand: updatedValues.makeBrand?.trim() || null,
            description: updatedValues.description,
            unit: updatedValues.unit,
            conversionUnit: conversion.conversionUnit,
            conversionFactor: conversion.conversionFactor,
            hsnCode,
            isActive: updatedValues.isActive,
            itemGroup: updatedValues.itemGroup ?? null,
            ...(resolvedTeamId !== undefined ? { teamId: resolvedTeamId } : {}),
            updatedBy: authenticatedUserId,
            updatedAt: new Date(),
            itemCode: nextItemCode,
        };
        let updated: { id: number } | undefined;
        try {
            [updated] = await tx.update(inventoryItems).set(values).where(eq(inventoryItems.id, id)).returning({ id: inventoryItems.id });
        } catch (error) {
            if (this.isUniqueViolation(error)) throw new ConflictException(`Item code ${nextItemCode} already exists`);
            throw error;
        }
        if (!updated) throw new NotFoundException(`Inventory item with ID ${id} not found`);
        await this.syncSpecifications(tx, updated.id, specifications, targetCatalogItem);
        return this.findById(updated.id, tx);
    }

    async softDelete(id: number): Promise<void> {
        await this.findById(id);
        await this.db.update(inventoryItems).set({ isActive: false, deletedAt: new Date(), updatedAt: new Date() }).where(eq(inventoryItems.id, id));
    }

    async validateTeamId(teamId: number): Promise<void> {
        try {
            const [team] = await this.db.select({ name: teams.name }).from(teams).where(eq(teams.id, teamId)).limit(1);
            if (!team || !["AC", "DC", "Common"].includes(team.name)) {
                throw new BadRequestException("Team must be AC, DC, or Common");
            }
        } catch (error) {
            if (error instanceof BadRequestException) throw error;
            this.logger.error(`Failed to validate Item Master team ${teamId}`, error instanceof Error ? error.stack : undefined);
            throw error;
        }
    }

    private async ensureUnique(
        data: Pick<ItemInput, "category" | "itemName" | "unit" | "makeBrand" | "modelNumber" | "specifications">,
        itemCode: string,
        excludeId?: number,
        db: ItemCodeQueryDb = this.db,
        forceBusinessKey = false,
    ) {
        let candidates: { id: number; itemCode: string; category?: string | null; modelNumber: string | null; makeBrand: string | null; specifications?: Record<string, string> }[];
        const usesBusinessKey = forceBusinessKey || itemCode.startsWith("ITM-") || /^[A-Z]+-\d{3}$/.test(itemCode);
        if (usesBusinessKey) {
            const normalizedCategory = (data.category || "").trim().toLowerCase();
            const normalizedName = data.itemName.trim().toLowerCase();
            const normalizedBrand = (data.makeBrand || "").trim().toLowerCase();
            const filters: SQL[] = [
                isNull(inventoryItems.deletedAt),
                sql`lower(trim(coalesce(${inventoryItems.category}, ''))) = ${normalizedCategory}`,
                sql`lower(trim(${inventoryItems.itemName})) = ${normalizedName}`,
                sql`lower(trim(coalesce(${inventoryItems.makeBrand}, ''))) = ${normalizedBrand}`,
                eq(inventoryItems.unit, data.unit),
            ];
            if (excludeId !== undefined) filters.push(ne(inventoryItems.id, excludeId));
            candidates = await db.select({
                id: inventoryItems.id,
                itemCode: inventoryItems.itemCode,
                category: inventoryItems.category,
                modelNumber: inventoryItems.modelNumber,
                makeBrand: inventoryItems.makeBrand,
            }).from(inventoryItems).where(and(...filters));
        } else {
            const filters: SQL[] = [eq(inventoryItems.itemCode, itemCode)];
            if (excludeId !== undefined) filters.push(ne(inventoryItems.id, excludeId));
            candidates = await db.select({
                id: inventoryItems.id,
                itemCode: inventoryItems.itemCode,
                category: inventoryItems.category,
                modelNumber: inventoryItems.modelNumber,
                makeBrand: inventoryItems.makeBrand,
            }).from(inventoryItems).where(and(...filters)).limit(1);
        }
        const specsByCandidateId = usesBusinessKey && candidates.length
            ? await this.loadSpecificationsMap(candidates.map(c => c.id), db)
            : new Map<number, Record<string, string>>();
        const normalize = (value: unknown): string => String(value ?? "").trim().toLowerCase();
        const normalizedSpecifications = (value: Record<string, string> | null | undefined) => Object.entries(value || {}).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => `${normalize(key)}=${normalize(entry)}`).join("&");
        const duplicate = candidates.find(candidate => {
            if (!usesBusinessKey) return true;
            const candidateSpecs = specsByCandidateId.get(candidate.id) ?? candidate.specifications ?? {};
            return normalize(candidate.category) === normalize(data.category)
                && normalize(candidate.makeBrand) === normalize(data.makeBrand)
                && normalize(candidate.modelNumber) === normalize(data.modelNumber)
                && normalizedSpecifications(candidateSpecs) === normalizedSpecifications(data.specifications);
        });
        if (duplicate) {
            if (usesBusinessKey) {
                throw new ConflictException(`An item with the same name, make/brand and unit already exists (code ${duplicate.itemCode})`);
            }
            throw new ConflictException(`Item code ${duplicate.itemCode} already exists`);
        }
    }

    private async assertItemCodeAvailable(itemCode: string, excludeId: number, db: Pick<DbInstance, "select"> = this.db) {
        const [existing] = await db.select({ id: inventoryItems.id })
            .from(inventoryItems)
            .where(and(eq(inventoryItems.itemCode, itemCode), ne(inventoryItems.id, excludeId)))
            .limit(1);
        if (existing) throw new ConflictException(`Item code ${itemCode} already exists`);
    }

    private isUniqueViolation(error: unknown): boolean {
        const candidate = error as { code?: string; cause?: { code?: string } };
        return candidate?.code === "23505" || candidate?.cause?.code === "23505";
    }

    private resolveItemConversion(unit: string, conversionUnit: string | null | undefined, factor: unknown, specifications: Record<string, string>, allowedPairs?: CatalogConversionPair[]) {
        try {
            return resolveConversion(unit, conversionUnit, factor, specifications, allowedPairs);
        } catch (error) {
            throw new BadRequestException(error instanceof Error ? error.message : "Invalid item conversion");
        }
    }

    private applicableSpecifications(category: string, itemName: string, specifications: Record<string, string>, catalog: CatalogCategory[] = []) {
        const catalogItem = findCatalogItem(category, itemName, catalog);
        if (!catalogItem) return specifications;
        return Object.fromEntries(Object.entries(specifications).filter(([key]) => {
            const field = catalogItem.fields.find(candidate => candidate.key === key);
            return !field || fieldIsVisible(specifications, field);
        }));
    }

    private async nextItemCode() {
        const { rows } = await this.db.execute<{ nextval: string }>(sql`SELECT nextval('inventory_item_code_seq') AS nextval`);
        const nextValue = rows[0]?.nextval;
        if (!nextValue) throw new Error("Unable to generate an inventory item code");
        return `ITM-${String(nextValue).padStart(4, "0")}`;
    }
}
