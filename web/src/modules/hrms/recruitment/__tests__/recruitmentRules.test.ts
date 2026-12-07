import assert from "node:assert/strict";
import test from "node:test";
import { SAMPLE_CANDIDATES, SAMPLE_VACANCIES } from "../seedData.ts";
import {
    buildDuplicateCandidateIndex,
    buildEntityByIdMap,
    buildOpenPositionsSet,
    buildVacancySeatSummaryMap,
    buildWaMeUrl,
    calculateOverallScreeningScore,
    calculateReferralPaymentDueDate,
    checkStepGateStatus,
    createActivityLogEntry,
    deriveCandidateState,
    findDuplicateCandidate,
    formatActivityLogLine,
    formatAmountOrPlaceholder,
    formatDdMmYyyy,
    generateNextCandidateCode,
    generateNextVacancyCode,
    getEligibleVacanciesForCandidateRole,
    getVacancySeatSummary,
    interpolateWhatsAppTemplate,
    isPositionUniqueAmongOpenRoles,
    mapToCandidateListDtos,
    mapToVacancyListDtos,
} from "../utils.ts";

// ---------------------------------------------------------------------------
// Section 8 Business Rules Unit Tests
// ---------------------------------------------------------------------------

test("Activity log formats strictly as DD.MM.YY: Initials: Note", () => {
    const entry = createActivityLogEntry(
        "vacancy",
        "vac-1",
        "Priya Nair",
        "JD finalized and published.",
        "2026-11-28T10:00:00.000Z"
    );
    assert.equal(entry.formattedDate, "28.11.26");
    assert.equal(entry.initials, "PN");
    assert.equal(
        formatActivityLogLine(entry),
        "28.11.26: PN: JD finalized and published."
    );
});

test("Date formatting converts ISO YYYY-MM-DD to DD-MM-YYYY", () => {
    assert.equal(formatDdMmYyyy("2026-11-28"), "28-11-2026");
    assert.equal(formatDdMmYyyy(null), "—");
    assert.equal(formatDdMmYyyy(""), "—");
});

test("Auto-generates sequential VC-### and RC-### codes", () => {
    assert.equal(generateNextVacancyCode([]), "VC-001");
    assert.equal(
        generateNextVacancyCode(["VC-001", "VC-013", "VC-009"]),
        "VC-014"
    );
    assert.equal(generateNextCandidateCode([]), "RC-001");
    assert.equal(
        generateNextCandidateCode(["RC-001", "RC-020", "RC-005"]),
        "RC-021"
    );
});

test("Role dropdown rule: only Active vacancies with a Finalized JD are eligible", () => {
    const eligible = getEligibleVacanciesForCandidateRole(SAMPLE_VACANCIES);
    assert.ok(eligible.length > 0);
    for (const v of eligible) {
        assert.equal(v.status, "Active");
        assert.equal(v.jdStatus, "Finalized");
    }
    // On Hold & Filled vacancies must NOT appear
    for (const v of SAMPLE_VACANCIES.filter(x => x.status !== "Active")) {
        assert.equal(
            eligible.some(e => e.id === v.id),
            false
        );
    }
});

test("Position title must be unique among open roles (case-insensitive)", () => {
    const activeVac = SAMPLE_VACANCIES.find(v => v.status === "Active")!;
    assert.equal(
        isPositionUniqueAmongOpenRoles(activeVac.position.toLowerCase(), SAMPLE_VACANCIES),
        false
    );
    // Allowed when editing the same vacancy
    assert.equal(
        isPositionUniqueAmongOpenRoles(activeVac.position, SAMPLE_VACANCIES, activeVac.id),
        true
    );
    // Filled role title can be reopened as a new requisition
    const filledVac = SAMPLE_VACANCIES.find(v => v.status === "Filled")!;
    assert.equal(
        isPositionUniqueAmongOpenRoles(filledVac.position, SAMPLE_VACANCIES),
        true
    );
    // Brand new title is unique
    assert.equal(
        isPositionUniqueAmongOpenRoles("Senior BMS Engineer", SAMPLE_VACANCIES),
        true
    );
});

test("Screening overall score averages Primary & Secondary to 1 decimal", () => {
    assert.equal(calculateOverallScreeningScore(4, 5), 4.5);
    assert.equal(calculateOverallScreeningScore(3, 3), 3.0);
    assert.equal(calculateOverallScreeningScore(1, 2), 1.5);
});

test("Duplicate check detects existing candidate by Email or Contact No.", () => {
    const first = SAMPLE_CANDIDATES[0]!;
    const byEmail = findDuplicateCandidate(
        SAMPLE_CANDIDATES,
        first.email.toUpperCase(),
        "9999999999"
    );
    assert.equal(byEmail?.candidateCode, first.candidateCode);

    const byPhone = findDuplicateCandidate(
        SAMPLE_CANDIDATES,
        "new.person@example.com",
        `+91 ${first.contactNo}`
    );
    assert.equal(byPhone?.candidateCode, first.candidateCode);

    const excluded = findDuplicateCandidate(
        SAMPLE_CANDIDATES,
        first.email,
        first.contactNo,
        first.id
    );
    assert.equal(excluded, null);

    const unique = findDuplicateCandidate(
        SAMPLE_CANDIDATES,
        "unique.candidate@example.com",
        "9000011111"
    );
    assert.equal(unique, null);
});

test("Referral due date = Joining Date + 90 days ONLY when Joined and Employee Referral", () => {
    assert.equal(
        calculateReferralPaymentDueDate(
            "2026-09-02",
            "Joined",
            "Employee Referral"
        ),
        "2026-12-01"
    );
    // Never calculate for blank date
    assert.equal(
        calculateReferralPaymentDueDate("", "Joined", "Employee Referral"),
        null
    );
    assert.equal(
        calculateReferralPaymentDueDate(null, "Joined", "Employee Referral"),
        null
    );
    // Never calculate for non-Joined candidates
    assert.equal(
        calculateReferralPaymentDueDate(
            "2026-09-02",
            "Offer Released",
            "Employee Referral"
        ),
        null
    );
    assert.equal(
        calculateReferralPaymentDueDate(
            "2026-09-02",
            "Did Not Join",
            "Employee Referral"
        ),
        null
    );
    // Never calculate for non-Referral sources
    assert.equal(
        calculateReferralPaymentDueDate("2026-09-02", "Joined", "LinkedIn"),
        null
    );
});

test("Vacancy seat summary derives filled and open seats accurately", () => {
    const vac1 = SAMPLE_VACANCIES[0]!;
    const summary1 = getVacancySeatSummary(vac1, SAMPLE_CANDIDATES);
    assert.equal(summary1.totalSeats, vac1.totalVacancies);
    assert.equal(summary1.filledSeats + summary1.openSeats, summary1.totalSeats);
});

test("Candidate stage status derivation across pipeline outcomes", () => {
    assert.equal(
        deriveCandidateState({ screeningDecision: "Pruning Rejected" })
            .isClosed,
        true
    );
    assert.equal(
        deriveCandidateState({ latestCallOutcome: "Not Interested" }).isClosed,
        true
    );
    assert.equal(
        deriveCandidateState({ latestCallOutcome: "Interested" }).currentStatus,
        "Interested"
    );
    assert.equal(
        deriveCandidateState({
            hrRecommendation: "Shortlist for Technical Interview",
        }).currentStatus,
        "Shortlisted"
    );
    assert.equal(
        deriveCandidateState({
            technicalRecommendation: "Selected for Director Interview",
        }).currentStatus,
        "Selected for Director Interview"
    );
    assert.equal(
        deriveCandidateState({ directorDecision: "Selected" }).currentStatus,
        "Selected"
    );
    assert.equal(
        deriveCandidateState({
            offerReleased: true,
            offerResponse: "Pending",
        }).currentStatus,
        "Offer Released"
    );
    assert.equal(
        deriveCandidateState({ joiningStatus: "Joined" }).isClosed,
        true
    );
});

test("Stage gating locks Steps 4–8 until prerequisite decision passes", () => {
    const baseCand = SAMPLE_CANDIDATES[0]!;
    const screeningOnly = {
        ...baseCand,
        currentStatus: "Pruning Cleared",
        callLogs: [],
        interviews: [],
        offer: null,
        joining: null,
    };
    assert.equal(checkStepGateStatus(screeningOnly, 4).allowed, false);
    assert.equal(checkStepGateStatus(screeningOnly, 5).allowed, false);
    assert.equal(checkStepGateStatus(screeningOnly, 7).allowed, false);

    const interestedCand = {
        ...screeningOnly,
        callLogs: [
            {
                id: "c-test",
                candidateId: baseCand.id,
                callDate: "2026-01-01",
                callTime: "10:00",
                outcome: "Interested" as const,
                remarks: "",
                currentSalary: null,
                expectedSalary: null,
                noticePeriod: null,
                reasonForChange: null,
                loggedBy: "HR",
                createdAt: "2026-01-01T10:00:00.000Z",
            },
        ],
    };
    assert.equal(checkStepGateStatus(interestedCand, 4).allowed, true);
    assert.equal(checkStepGateStatus(interestedCand, 5).allowed, false);
});

test("WhatsApp template interpolation, wa.me URL, and [AMOUNT] placeholder formatting", () => {
    const text = interpolateWhatsAppTemplate(
        "Hello {{candidateName}}, interview for {{role}} at {{interviewTime}} ({{amount}}).",
        {
            candidateName: "Nikhil Sawant",
            role: "HVAC Tender Executive",
            interviewTime: "02-12-2026 11:00",
            amount: formatAmountOrPlaceholder(null, true),
        }
    );
    assert.equal(
        text,
        "Hello Nikhil Sawant, interview for HVAC Tender Executive at 02-12-2026 11:00 ([AMOUNT])."
    );
    const url = buildWaMeUrl("9820667788", text);
    assert.ok(url.startsWith("https://wa.me/919820667788?text="));
});

test("Sample data matches Excel tracker counts and sample flags", () => {
    assert.equal(SAMPLE_VACANCIES.length, 13);
    assert.equal(SAMPLE_VACANCIES.filter(v => v.status === "Active").length, 6);
    assert.equal(SAMPLE_VACANCIES.filter(v => v.status === "On Hold").length, 4);
    assert.equal(SAMPLE_VACANCIES.filter(v => v.status === "Filled").length, 3);
    assert.equal(SAMPLE_CANDIDATES.length, 8);
    assert.ok(SAMPLE_VACANCIES.every(v => v.isSample === true));
    assert.ok(SAMPLE_CANDIDATES.every(c => c.isSample === true));
});

test("O(1) Map/Set indexers and lightweight DTO mappers produce exact flattened fields", () => {
    const seatMap = buildVacancySeatSummaryMap(SAMPLE_VACANCIES, SAMPLE_CANDIDATES);
    const vac1 = SAMPLE_VACANCIES[0]!;
    assert.equal(seatMap.get(vac1.id)?.totalSeats, vac1.totalVacancies);

    const vacancyDtos = mapToVacancyListDtos(SAMPLE_VACANCIES, SAMPLE_CANDIDATES);
    assert.equal(vacancyDtos.length, SAMPLE_VACANCIES.length);
    const vac1Dto = vacancyDtos.find(v => v.id === vac1.id)!;
    assert.ok(vac1Dto.candidatesCount >= 1);

    const vacanciesById = buildEntityByIdMap(SAMPLE_VACANCIES);
    const candidateDtos = mapToCandidateListDtos(SAMPLE_CANDIDATES, vacanciesById);
    assert.equal(candidateDtos.length, SAMPLE_CANDIDATES.length);
    assert.equal(candidateDtos[0]?.vacancyCode, "VC-001");

    const openSet = buildOpenPositionsSet(SAMPLE_VACANCIES);
    const activeVac = SAMPLE_VACANCIES.find(v => v.status === "Active")!;
    assert.equal(isPositionUniqueAmongOpenRoles(activeVac.position.toLowerCase(), openSet), false);

    const first = SAMPLE_CANDIDATES[0]!;
    const dupIdx = buildDuplicateCandidateIndex(SAMPLE_CANDIDATES, SAMPLE_CANDIDATES[1]!.id);
    assert.equal(
        findDuplicateCandidate(dupIdx, first.email.toUpperCase(), "0000000000")?.candidateCode,
        first.candidateCode
    );
});

