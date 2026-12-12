import assert from "node:assert/strict";
import test from "node:test";
import { UNIT_OPTIONS } from "../src/modules/accounts/inventory-items/helpers/inventoryItem.config.ts";

test("exposes every supported unit", () => {
    assert.deepEqual(UNIT_OPTIONS, [
        "Kg",
        "Kgs.",
        "Mtr",
        "Mtrs.",
        "Ft",
        "Length (3M)",
        "Length (6M)",
        "Nos.",
        "Pcs",
        "RMtr",
        "RMtr.",
        "Sq. Mtr.",
        "Sq. Mtrs.",
        "Litre",
        "Can",
        "Container",
        "Pair",
        "Pairs",
        "Set",
    ]);
});
