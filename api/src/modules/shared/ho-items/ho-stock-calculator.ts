import { BadRequestException, Injectable } from "@nestjs/common";
import type { HoMovementType } from "./dto/ho-items.dto";

export interface StockAdjustment {
    movementType: HoMovementType;
    qty: string;
    finalUnits: number;
}

/**
 * Pure domain utility for integer-hundredths stock math.
 * Avoids floating-point drift (e.g., 0.1 + 0.2 = 0.30000000000000004).
 */
@Injectable()
export class HoStockCalculator {
    private static readonly SCALE = 100;

    toUnits(value: number | string): number {
        return Math.round(Number(value) * HoStockCalculator.SCALE);
    }

    fromUnits(units: number): number {
        return units / HoStockCalculator.SCALE;
    }

    roundQty(value: number | string): number {
        return this.fromUnits(this.toUnits(value));
    }

    formatDecimal(value: number | string): string {
        return Number(value).toFixed(2);
    }

    formatUnits(units: number): string {
        return this.fromUnits(units).toFixed(2);
    }

    computeLinePricing(qty: number, rate: number, gstPercent = 0) {
        const taxableCents = Math.round(qty * rate * HoStockCalculator.SCALE);
        const gstCents = Math.round((taxableCents * gstPercent) / 100);
        const totalCents = taxableCents + gstCents;
        return {
            taxableCents,
            gstCents,
            totalCents,
            taxable: this.formatUnits(taxableCents),
            gst: this.formatUnits(gstCents),
            total: this.formatUnits(totalCents),
        };
    }

    computeAdjustment(current: number | string, target: number): StockAdjustment | null {
        const targetUnits = this.toUnits(target);
        if (targetUnits < 0) {
            throw new BadRequestException("Quantity cannot be negative");
        }
        const currentUnits = this.toUnits(current);
        const diffUnits = targetUnits - currentUnits;
        if (diffUnits === 0) {
            return null;
        }
        return {
            movementType: diffUnits > 0 ? "IN" : "OUT",
            qty: this.formatUnits(Math.abs(diffUnits)),
            finalUnits: targetUnits,
        };
    }

    assertSufficientStock(
        requestedItems: ReadonlyArray<{ hoItemId: number; qty: number }>,
        itemMeta: ReadonlyMap<number, { itemDescription: string }>,
        availableUnitsByItem: ReadonlyMap<number, number>
    ): void {
        const requestedUnitsByItem = new Map<number, number>();
        for (const item of requestedItems) {
            const units = this.toUnits(item.qty);
            if (units <= 0) {
                throw new BadRequestException("Quantity must be greater than 0");
            }
            requestedUnitsByItem.set(item.hoItemId, (requestedUnitsByItem.get(item.hoItemId) ?? 0) + units);
        }

        for (const [hoItemId, totalOutUnits] of requestedUnitsByItem.entries()) {
            const row = itemMeta.get(hoItemId);
            const availableUnits = availableUnitsByItem.get(hoItemId) ?? 0;
            if (totalOutUnits > availableUnits) {
                const label = row?.itemDescription ?? `Item #${hoItemId}`;
                throw new BadRequestException(
                    `Insufficient stock for "${label}" (available: ${this.fromUnits(availableUnits)}, requested: ${this.fromUnits(totalOutUnits)})`
                );
            }
        }
    }
}
