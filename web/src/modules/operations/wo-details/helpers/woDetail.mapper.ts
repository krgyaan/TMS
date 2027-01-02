import type {
  Contact,
  Page1FormValues,
  Page2FormValues,
  Page3FormValues,
  Page4FormValues,
  Page5FormValues,
  Page6FormValues,
  Page7FormValues,
  WoDetailData,
} from "./woDetail.types";

const stringToBool = (val: string | undefined | null): boolean => {
  if (!val) return false;
  const lower = val.toLowerCase();
  if (lower === "true" || lower === "yes") return true;
  return false;
};

const boolToString = (val: boolean | undefined | null): string | undefined => {
  if (val === true) return "true";
  if (val === false) return "false";
  return undefined;
};

const emptyStringToNull = (val: string | undefined | null): string | null | undefined => {
  if (val === "") return null;
  return val;
};

const toOptionalNumber = (val: unknown): number | undefined => {
  if (val === null || val === undefined || val === "") return undefined;
  const parsed = Number(val);
  return Number.isNaN(parsed) ? undefined : parsed;
};

const normalizeBoqItems = (items: unknown): NonNullable<Page4FormValues["billingBoq"]> => {
  if (!Array.isArray(items)) return [];
  return items.map((raw) => {
    const item = raw as Record<string, unknown>;
    return {
      ...item,
      inventoryItemId: toOptionalNumber(item.inventoryItemId),
      quantity: toOptionalNumber(item.quantity),
      rate: toOptionalNumber(item.rate),
      amount: toOptionalNumber(item.amount),
      gstRate: toOptionalNumber(item.gstRate) ?? 0,
      gstAmount: toOptionalNumber(item.gstAmount),
      totalAmount: toOptionalNumber(item.totalAmount),
    } as NonNullable<Page4FormValues["billingBoq"]>[number];
  });
};

const contactDepartments: NonNullable<Contact["departments"]>[] = ["EIC", "User", "C&P", "Finance"];

const isContactDepartment = (
  value: unknown
): value is NonNullable<Contact["departments"]> =>
  typeof value === "string" &&
  contactDepartments.includes(value as NonNullable<Contact["departments"]>);

const contactText = (value: unknown): string => (typeof value === "string" ? value : "");

export const normalizeContact = (raw: unknown): Contact => {
  const contact = (raw ?? {}) as Record<string, unknown>;

  return {
    id: typeof contact.id === "number" ? contact.id : undefined,
    organization: contactText(contact.organization),
    departments: isContactDepartment(contact.departments) ? contact.departments : undefined,
    name: contactText(contact.name),
    designation: contactText(contact.designation),
    phone: contactText(contact.phone),
    email: contactText(contact.email),
  };
};

export const normalizeContacts = (contacts: unknown): Contact[] => {
  if (!Array.isArray(contacts)) return [];
  return contacts.map(normalizeContact);
};

const trimmedOrNull = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const checklistDefaults = {
  completeTenderDocuments: "false",
  tenderInfo: "false",
  emdInformation: "false",
  physicalDocumentsSubmission: "false",
  rfq: "false",
  quotation: "false",
  tqDocument: "false",
  priceBreakup: "false",
  documentChecklist: "false",
  costingSheet: "false",
  result: "false",
} as const;

type ChecklistKey = keyof typeof checklistDefaults;

const normalizeChecklistValue = (value: unknown): string | undefined => {
  if (typeof value === "boolean") return String(value);
  if (typeof value === "string") return value;
  if (value == null) return undefined;
  return undefined;
};

export const normalizeTenderChecklist = (
  raw: unknown
): Record<ChecklistKey, string> => {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const normalized = { ...checklistDefaults } as Record<ChecklistKey, string>;

  for (const key of Object.keys(checklistDefaults) as ChecklistKey[]) {
    normalized[key] = normalizeChecklistValue(source[key]) ?? checklistDefaults[key];
  }

  return normalized;
};

export const formToApi = {
  page1(form: Page1FormValues) {
    return {
      contacts: form.contacts?.map((c) => ({
        id: c.id,
        name: trimmedOrNull(c.name),
        organization: trimmedOrNull(c.organization),
        departments: c.departments || null,
        designation: trimmedOrNull(c.designation),
        phone: trimmedOrNull(c.phone),
        email: trimmedOrNull(c.email),
      })),
      tenderDocumentsChecklist: form.tenderDocumentsChecklist,
    };
  },

  page2(form: Page2FormValues) {
    const isPbgApplicable = stringToBool(form.isPbgApplicable);
    const pbgBgDetails = isPbgApplicable ? (form.pbgBgDetails ?? null) : null;
    const pbgFormatFiles =
      pbgBgDetails && Array.isArray((pbgBgDetails as Record<string, unknown>).bgFormatFiles)
        ? ((pbgBgDetails as Record<string, unknown>).bgFormatFiles as unknown[]).filter(
            (file): file is string => typeof file === "string" && file.trim() !== ""
          )
        : [];

    return {
      ldApplicable: stringToBool(form.ldApplicable),
      maxLd: emptyStringToNull(form.maxLd),
      ldStartDate: emptyStringToNull(form.ldStartDate),
      maxLdDate: emptyStringToNull(form.maxLdDate),
      isPbgApplicable,
      filledBgFormat: pbgFormatFiles.length ? pbgFormatFiles : null,
      pbgBgDetails,
      // pbgBgId is owned by the acceptance flow; normal saves must not overwrite it.
      isContractAgreement: stringToBool(form.isContractAgreement),
      contractAgreementFormat: form.contractAgreementFormat?.length ? form.contractAgreementFormat : null,
      detailedPoApplicable: stringToBool(form.detailedPoApplicable),
      detailedPoFollowupId: form.detailedPoFollowupId ?? null,
    };
  },

  page3(form: Page3FormValues) {
    return {
      swotStrengths: form.swotStrengths || null,
      swotWeaknesses: form.swotWeaknesses || null,
      swotOpportunities: form.swotOpportunities || null,
      swotThreats: form.swotThreats || null,
    };
  },

  page4(form: Page4FormValues) {
    return {
      orderNature: form.orderNature || undefined,
      buybackBoqApplicable: stringToBool(form.buybackBoqApplicable),
      billingBoq: form.billingBoq
        ?.filter((item) => item.itemDescription?.trim())
        .map((item) => ({
          id: item.id,
          srNo: item.srNo,
          inventoryItemId: item.inventoryItemId ?? null,
          itemCode: item.itemCode || null,
          itemDescription: item.itemDescription,
          hsnSac: item.hsnSac || null,
          unit: item.unit?.trim() || null,
          quantity: item.quantity,
          rate: item.rate,
          gstRate: item.gstRate ?? 0,
          amount: item.amount,
          sortOrder: item.sortOrder,
        })),
      buybackBoq: form.buybackBoq
        ?.filter((item) => item.itemDescription?.trim())
        .map((item) => ({
          id: item.id,
          srNo: item.srNo,
          inventoryItemId: item.inventoryItemId ?? null,
          itemCode: item.itemCode || null,
          itemDescription: item.itemDescription,
          hsnSac: item.hsnSac || null,
          unit: item.unit?.trim() || null,
          quantity: item.quantity,
          rate: item.rate,
          gstRate: item.gstRate ?? 0,
          amount: item.amount,
          sortOrder: item.sortOrder,
        })),
      billingAddresses: form.billingAddresses?.map((a) => ({
        id: a.id,
        srNos: a.srNos,
        customerName: a.customerName,
        address: a.address,
        gst: a.gst || null,
      })),
      shippingAddresses: form.shippingAddresses?.map((a) => ({
        id: a.id,
        srNos: a.srNos,
        customerName: a.customerName,
        address: a.address,
        gst: a.gst || null,
      })),
    };
  },

  page5(form: Page5FormValues) {
    return {
      siteVisitNeeded: stringToBool(form.siteVisitNeeded),
      siteVisitPerson: form.siteVisitPerson?.name?.trim()
        ? {
            name: form.siteVisitPerson.name,
            phone: form.siteVisitPerson.phone || "",
            email: form.siteVisitPerson.email || "",
          }
        : null,
      documentsFromTendering: form.documentsFromTendering || null,
      documentsNeeded: form.documentsNeeded || null,
      documentsInHouse: form.documentsInHouse || null,
    };
  },

  page6(form: Page6FormValues) {
    return {
      costingSheetLink: emptyStringToNull(form.costingSheetLink),
      hasDiscrepancies: stringToBool(form.hasDiscrepancies),
      discrepancyComments: emptyStringToNull(form.discrepancyComments),
    };
  },

  page7(form: Page7FormValues) {
    return {
      oeWoAmendmentNeeded: stringToBool(form.oeWoAmendmentNeeded),
      amendments: form.amendments?.map((a) => ({
        id: a.id,
        pageNo: a.pageNo,
        clauseNo: a.clauseNo,
        currentStatement: a.currentStatement,
        correctedStatement: a.correctedStatement,
      })),
      oeSignaturePrepared: stringToBool(form.oeSignaturePrepared),
      courierRequestPrepared: stringToBool(form.courierRequestPrepared),
    };
  },
};

type ApiResponse = Partial<WoDetailData>;

export const apiToForm = {
  page1(api: ApiResponse): Partial<Page1FormValues> {
    const contacts = normalizeContacts(api.contacts);
    return {
      contacts: contacts.length ? contacts : undefined,
      tenderDocumentsChecklist: api.tenderDocumentsChecklist == null
        ? undefined
        : normalizeTenderChecklist(api.tenderDocumentsChecklist),
    };
  },

  page2(api: ApiResponse): Partial<Page2FormValues> {
    const pbgBgDetails = (api.pbgBgDetails as Record<string, unknown> | null | undefined) ?? undefined;
    const bgFormatFilesFromDetails = Array.isArray(pbgBgDetails?.bgFormatFiles)
      ? (pbgBgDetails.bgFormatFiles as unknown[]).filter(
          (file): file is string => typeof file === "string" && file.trim() !== ""
        )
      : [];
    return {
      ldApplicable: boolToString(api.ldApplicable as boolean | undefined | null) ?? "false",
      maxLd: (api.maxLd as string) ?? "",
      ldStartDate: (api.ldStartDate as string) ?? "",
      maxLdDate: (api.maxLdDate as string) ?? "",
      isPbgApplicable: boolToString(api.isPbgApplicable as boolean | undefined | null) ?? "false",
      filledBgFormat: (api.filledBgFormat as string[])?.length
        ? (api.filledBgFormat as string[])
        : bgFormatFilesFromDetails,
      pbgBgDetails,
      pbgBgId: (api.pbgBgId as number | null | undefined) ?? undefined,
      isContractAgreement: boolToString(api.isContractAgreement as boolean | undefined | null) ?? "false",
      contractAgreementFormat: (api.contractAgreementFormat as string[]) ?? [],
      detailedPoApplicable: boolToString(api.detailedPoApplicable as boolean | undefined | null) ?? "false",
      detailedPoFollowupId: (api.detailedPoFollowupId as number | undefined) ?? undefined,
    };
  },

  page3(api: ApiResponse): Partial<Page3FormValues> {
    return {
      swotStrengths: (api.swotStrengths as string) ?? "",
      swotWeaknesses: (api.swotWeaknesses as string) ?? "",
      swotOpportunities: (api.swotOpportunities as string) ?? "",
      swotThreats: (api.swotThreats as string) ?? "",
    };
  },

  page4(api: ApiResponse): Partial<Page4FormValues> {
    return {
      buybackBoqApplicable: boolToString(api.buybackBoqApplicable as boolean | undefined | null) ?? "false",
      billingBoq: normalizeBoqItems(api.billingBoq),
      buybackBoq: normalizeBoqItems(api.buybackBoq),
      billingAddresses: (api.billingAddresses as Page4FormValues["billingAddresses"]) ?? undefined,
      shippingAddresses: (api.shippingAddresses as Page4FormValues["shippingAddresses"]) ?? undefined,
    };
  },

  page5(api: ApiResponse): Partial<Page5FormValues> {
    return {
      siteVisitNeeded: boolToString(api.siteVisitNeeded as boolean | undefined | null),
      siteVisitPerson: (api.siteVisitPerson as Page5FormValues["siteVisitPerson"]) ?? undefined,
      documentsFromTendering: (api.documentsFromTendering as Page5FormValues["documentsFromTendering"]) ?? undefined,
      documentsNeeded: (api.documentsNeeded as Page5FormValues["documentsNeeded"]) ?? undefined,
      documentsInHouse: (api.documentsInHouse as Page5FormValues["documentsInHouse"]) ?? undefined,
    };
  },

  page6(api: ApiResponse): Partial<Page6FormValues> {
    return {
      costingSheetLink: (api.costingSheetLink as string) ?? "",
      hasDiscrepancies: boolToString(api.hasDiscrepancies as boolean | undefined | null),
      discrepancyComments: (api.discrepancyComments as string) ?? "",
    };
  },

  page7(api: ApiResponse): Partial<Page7FormValues> {
    return {
      oeWoAmendmentNeeded: boolToString(api.oeWoAmendmentNeeded as boolean | undefined | null),
      amendments: (api.amendments as Page7FormValues["amendments"]) ?? undefined,
      oeSignaturePrepared: boolToString(api.oeSignaturePrepared as boolean | undefined | null),
      courierRequestPrepared: boolToString(api.courierRequestPrepared as boolean | undefined | null),
    };
  },
};
