// ============================================================================
// SEED DATA — EXTRACTED VERBATIM FROM Recruitment_Tracker_(VE).xlsx
// Zero invented values: blank / N.A. cells are preserved as null.
// ============================================================================
import type {
  Candidate,
  Referral,
  SearchLogReference,
  TargetCompanyReference,
  Vacancy,
  WhatsAppTemplate,
} from "./types";

export const SAMPLE_EMPLOYEES: Array<{
  id: string;
  name: string;
  role: "HR" | "Team Leader" | "Director" | "Employee";
  department: string;
}> = [
  {
    "id": "emp-1",
    "name": "Mamta (MK - HR)",
    "role": "HR",
    "department": "Admin."
  },
  {
    "id": "emp-2",
    "name": "VM",
    "role": "HR",
    "department": "Admin."
  },
  {
    "id": "emp-3",
    "name": "Director",
    "role": "Director",
    "department": "Admin."
  },
  {
    "id": "emp-4",
    "name": "Aditya Vikram Singh",
    "role": "Team Leader",
    "department": "Admin."
  },
  {
    "id": "emp-5",
    "name": "Director-AC/DC",
    "role": "Director",
    "department": "Admin."
  },
  {
    "id": "emp-6",
    "name": "Zishan Khan",
    "role": "Team Leader",
    "department": "Admin."
  },
  {
    "id": "emp-7",
    "name": "Sajid Hussain",
    "role": "Team Leader",
    "department": "Admin."
  },
  {
    "id": "emp-8",
    "name": "Sajid Khan",
    "role": "Team Leader",
    "department": "Admin."
  },
  {
    "id": "emp-9",
    "name": "Imran Raza",
    "role": "Team Leader",
    "department": "Admin."
  }
];

export const SAMPLE_LOCATIONS: string[] = [
  "Sarita Vihar",
  "Badarpur",
  "Jasola",
  "Okhla",
  "Tughlakabad",
  "Ballabhgarh",
  "Surajkund",
  "Lajpat nagar",
  "Nehru Place",
  "Kailash Colony",
  "Shaheen Bagh",
  "Faridabad",
  "Mohan Estate",
  "Harkesh Nagar",
  "Govind Puri",
  "Kalka Ji/ KalkaJi",
  "Greater kailash",
  "Andrews Ganj",
  "Sri Niwas Puri/ Shri Niwas Puri",
  "Chirag Delhi",
  "Pushp Vihar",
  "Molarband",
  "Mohan Cooperative",
  "Pul Prahlad Pur",
  "Dayal Bagh"
];

export const SAMPLE_VACANCIES: Vacancy[] = [
  {
    "id": "vac-1",
    "vacancyCode": "VC-001",
    "position": "A/c. Exe. - Payable",
    "functionName": "F&A",
    "location": null,
    "startDate": "2025-12-18",
    "totalVacancies": 1,
    "reportingTo": "Imran Raza",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Annum",
    "status": "Filled",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": null,
    "progress": {
      "jd": {
        "status": "Done",
        "note": ""
      },
      "sourcing": {
        "status": "Done",
        "note": ""
      },
      "pruning": {
        "status": "Done",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Done",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Done",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Done",
        "note": ""
      },
      "offer": {
        "status": "Done",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [],
    "isSample": true,
    "createdAt": "2025-12-18T09:00:00.000Z",
    "updatedAt": "2025-12-18T09:00:00.000Z"
  },
  {
    "id": "vac-2",
    "vacancyCode": "VC-002",
    "position": "Front Office & Admin Executive",
    "functionName": "Admin.",
    "location": null,
    "startDate": "2025-12-04",
    "totalVacancies": 1,
    "reportingTo": "Director",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "Filled",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "18-25K/ 3 LPA",
    "progress": {
      "jd": {
        "status": "Done",
        "note": ""
      },
      "sourcing": {
        "status": "Done",
        "note": ""
      },
      "pruning": {
        "status": "Done",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Done",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Done",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Done",
        "note": ""
      },
      "offer": {
        "status": "Done",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-2-1",
        "entityType": "vacancy",
        "entityId": "vac-2",
        "timestamp": "2025-12-04T09:00:00.000Z",
        "formattedDate": "10.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Kajal joined on 10th Jan. 2026."
      },
      {
        "id": "vlog-vac-2-2",
        "entityType": "vacancy",
        "entityId": "vac-2",
        "timestamp": "2025-12-04T09:00:00.000Z",
        "formattedDate": "09.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Called Kajal She will come tomm (10.01.26) at 10 Am for joining"
      },
      {
        "id": "vlog-vac-2-3",
        "entityType": "vacancy",
        "entityId": "vac-2",
        "timestamp": "2025-12-04T09:00:00.000Z",
        "formattedDate": "08.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Kajal will join on time (10.01.26)"
      },
      {
        "id": "vlog-vac-2-4",
        "entityType": "vacancy",
        "entityId": "vac-2",
        "timestamp": "2025-12-04T09:00:00.000Z",
        "formattedDate": "07.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Kajal will join on time (10.01.26)"
      },
      {
        "id": "vlog-vac-2-5",
        "entityType": "vacancy",
        "entityId": "vac-2",
        "timestamp": "2025-12-04T09:00:00.000Z",
        "formattedDate": "06.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Kajal will join on time (10.01.26)"
      },
      {
        "id": "vlog-vac-2-6",
        "entityType": "vacancy",
        "entityId": "vac-2",
        "timestamp": "2025-12-04T09:00:00.000Z",
        "formattedDate": "05.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Kajal Resigned from her current compnay on 3rd Jan 26"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-04T09:00:00.000Z",
    "updatedAt": "2025-12-04T09:00:00.000Z"
  },
  {
    "id": "vac-3",
    "vacancyCode": "VC-003",
    "position": "Tender Executive-DC",
    "functionName": "DC",
    "location": null,
    "startDate": "2026-08-10",
    "totalVacancies": 2,
    "reportingTo": "Aditya Vikram Singh",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "Filled",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "18-25K",
    "progress": {
      "jd": {
        "status": "Done",
        "note": ""
      },
      "sourcing": {
        "status": "Done",
        "note": ""
      },
      "pruning": {
        "status": "Done",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Done",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Done",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Done",
        "note": ""
      },
      "offer": {
        "status": "Done",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-3-1",
        "entityType": "vacancy",
        "entityId": "vac-3",
        "timestamp": "2026-08-10T09:00:00.000Z",
        "formattedDate": "14.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Sweta and Ashutosh has joined, no further hiring required as of now"
      },
      {
        "id": "vlog-vac-3-2",
        "entityType": "vacancy",
        "entityId": "vac-3",
        "timestamp": "2026-08-10T09:00:00.000Z",
        "formattedDate": "01.09.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "2 interested candidates Did not came for the interview, 1 interested candidate shared with Manir, 15 candidates are in pipeline"
      },
      {
        "id": "vlog-vac-3-3",
        "entityType": "vacancy",
        "entityId": "vac-3",
        "timestamp": "2026-08-10T09:00:00.000Z",
        "formattedDate": "31.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "two candidates are coming for the interview"
      },
      {
        "id": "vlog-vac-3-4",
        "entityType": "vacancy",
        "entityId": "vac-3",
        "timestamp": "2026-08-10T09:00:00.000Z",
        "formattedDate": "22.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Ashutosh shared his documents, but not confirmed his joining date"
      },
      {
        "id": "vlog-vac-3-5",
        "entityType": "vacancy",
        "entityId": "vac-3",
        "timestamp": "2026-08-10T09:00:00.000Z",
        "formattedDate": "21.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Ilma has joined, two more candidates are also shortlisted"
      },
      {
        "id": "vlog-vac-3-6",
        "entityType": "vacancy",
        "entityId": "vac-3",
        "timestamp": "2026-08-10T09:00:00.000Z",
        "formattedDate": "13.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Shared a mail with inhouse employees for referrel, got 2 CVs"
      }
    ],
    "isSample": true,
    "createdAt": "2026-08-10T09:00:00.000Z",
    "updatedAt": "2026-08-10T09:00:00.000Z"
  },
  {
    "id": "vac-4",
    "vacancyCode": "VC-004",
    "position": "Business Development Manager",
    "functionName": "HVAC",
    "location": null,
    "startDate": "2025-12-26",
    "totalVacancies": 1,
    "reportingTo": "Director-AC/DC",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "On Hold",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "50K- 1L",
    "progress": {
      "jd": {
        "status": "Not Started",
        "note": ""
      },
      "sourcing": {
        "status": "Not Started",
        "note": ""
      },
      "pruning": {
        "status": "Not Started",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Not Started",
        "note": ""
      },
      "offer": {
        "status": "Not Started",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-4-1",
        "entityType": "vacancy",
        "entityId": "vac-4",
        "timestamp": "2025-12-26T09:00:00.000Z",
        "formattedDate": "10.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Piyush sir shortlisted Manoj's profile and asked me to take his reference check before offer, 14 candidates are in pipeline"
      },
      {
        "id": "vlog-vac-4-2",
        "entityType": "vacancy",
        "entityId": "vac-4",
        "timestamp": "2025-12-26T09:00:00.000Z",
        "formattedDate": "08.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Manoj came for the interview, feedback pending"
      },
      {
        "id": "vlog-vac-4-3",
        "entityType": "vacancy",
        "entityId": "vac-4",
        "timestamp": "2025-12-26T09:00:00.000Z",
        "formattedDate": "06.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Piyush sir asked to schedule a discussion meeting with Manoj"
      },
      {
        "id": "vlog-vac-4-4",
        "entityType": "vacancy",
        "entityId": "vac-4",
        "timestamp": "2025-12-26T09:00:00.000Z",
        "formattedDate": "29.07.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Arjun sir said manoj is a good fit candidate will discuss with Piyush sir"
      },
      {
        "id": "vlog-vac-4-5",
        "entityType": "vacancy",
        "entityId": "vac-4",
        "timestamp": "2025-12-26T09:00:00.000Z",
        "formattedDate": "28.07.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "One interested candidate is shortlisted for the interview, feedback pending for one candidate,"
      },
      {
        "id": "vlog-vac-4-6",
        "entityType": "vacancy",
        "entityId": "vac-4",
        "timestamp": "2025-12-26T09:00:00.000Z",
        "formattedDate": "27.07.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "One more shortlisted candidate shared with Arjun sir"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-26T09:00:00.000Z",
    "updatedAt": "2025-12-26T09:00:00.000Z"
  },
  {
    "id": "vac-5",
    "vacancyCode": "VC-005",
    "position": "HVAC Design Engineer",
    "functionName": "HVAC",
    "location": null,
    "startDate": "2026-12-02",
    "totalVacancies": 1,
    "reportingTo": "Zishan Khan",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "On Hold",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": null,
    "progress": {
      "jd": {
        "status": "Not Started",
        "note": ""
      },
      "sourcing": {
        "status": "Not Started",
        "note": ""
      },
      "pruning": {
        "status": "Not Started",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Not Started",
        "note": ""
      },
      "offer": {
        "status": "Not Started",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-5-1",
        "entityType": "vacancy",
        "entityId": "vac-5",
        "timestamp": "2026-12-02T09:00:00.000Z",
        "formattedDate": "21.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Arjun sir asked for the printout ofJD to make changes"
      },
      {
        "id": "vlog-vac-5-2",
        "entityType": "vacancy",
        "entityId": "vac-5",
        "timestamp": "2026-12-02T09:00:00.000Z",
        "formattedDate": "18.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "shared a mail with Arjun sir for more clearity on the role"
      },
      {
        "id": "vlog-vac-5-3",
        "entityType": "vacancy",
        "entityId": "vac-5",
        "timestamp": "2026-12-02T09:00:00.000Z",
        "formattedDate": "17.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Seema came for the interview Arjun sir rejected her,"
      },
      {
        "id": "vlog-vac-5-4",
        "entityType": "vacancy",
        "entityId": "vac-5",
        "timestamp": "2026-12-02T09:00:00.000Z",
        "formattedDate": "16.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Arjun sir gave me reference of Seema Arora for this profile I connected with her on linkedIn, Got her details, Scheduled interview for Monday (16.02.26)"
      }
    ],
    "isSample": true,
    "createdAt": "2026-12-02T09:00:00.000Z",
    "updatedAt": "2026-12-02T09:00:00.000Z"
  },
  {
    "id": "vac-6",
    "vacancyCode": "VC-006",
    "position": "Tender (Exe./ A.M.) -UPS",
    "functionName": "DC",
    "location": null,
    "startDate": "2025-12-17",
    "totalVacancies": 1,
    "reportingTo": "Aditya Vikram Singh",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "On Hold",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "20-35K/50K",
    "progress": {
      "jd": {
        "status": "Not Started",
        "note": ""
      },
      "sourcing": {
        "status": "Not Started",
        "note": ""
      },
      "pruning": {
        "status": "Not Started",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Not Started",
        "note": ""
      },
      "offer": {
        "status": "Not Started",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-6-1",
        "entityType": "vacancy",
        "entityId": "vac-6",
        "timestamp": "2025-12-17T09:00:00.000Z",
        "formattedDate": "14.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Pruning is done need to share the intro msg and call the candidate"
      },
      {
        "id": "vlog-vac-6-2",
        "entityType": "vacancy",
        "entityId": "vac-6",
        "timestamp": "2025-12-17T09:00:00.000Z",
        "formattedDate": "13.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Pruning is still pending"
      },
      {
        "id": "vlog-vac-6-3",
        "entityType": "vacancy",
        "entityId": "vac-6",
        "timestamp": "2025-12-17T09:00:00.000Z",
        "formattedDate": "12.03.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "2 Cvs added in tracker need to prune the CVS"
      },
      {
        "id": "vlog-vac-6-4",
        "entityType": "vacancy",
        "entityId": "vac-6",
        "timestamp": "2025-12-17T09:00:00.000Z",
        "formattedDate": "11.03.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Got 2 CVs from Linkedin"
      },
      {
        "id": "vlog-vac-6-5",
        "entityType": "vacancy",
        "entityId": "vac-6",
        "timestamp": "2025-12-17T09:00:00.000Z",
        "formattedDate": "10.03.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Piyush sir gave me 1 profile from linkedin for this postion"
      },
      {
        "id": "vlog-vac-6-6",
        "entityType": "vacancy",
        "entityId": "vac-6",
        "timestamp": "2025-12-17T09:00:00.000Z",
        "formattedDate": "24.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Did not get any revert on this position"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-17T09:00:00.000Z",
    "updatedAt": "2025-12-17T09:00:00.000Z"
  },
  {
    "id": "vac-7",
    "vacancyCode": "VC-007",
    "position": "Service Engineer",
    "functionName": "DC",
    "location": null,
    "startDate": "2026-01-06",
    "totalVacancies": 1,
    "reportingTo": "Sajid Hussain",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "On Hold",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "25-32K/3.84 LPA",
    "progress": {
      "jd": {
        "status": "Not Started",
        "note": ""
      },
      "sourcing": {
        "status": "Not Started",
        "note": ""
      },
      "pruning": {
        "status": "Not Started",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Not Started",
        "note": ""
      },
      "offer": {
        "status": "Not Started",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-7-1",
        "entityType": "vacancy",
        "entityId": "vac-7",
        "timestamp": "2026-01-06T09:00:00.000Z",
        "formattedDate": "11.03.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Naukri resdex is required, and will also post this job on linkedin"
      },
      {
        "id": "vlog-vac-7-2",
        "entityType": "vacancy",
        "entityId": "vac-7",
        "timestamp": "2026-01-06T09:00:00.000Z",
        "formattedDate": "10.03.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Piyush sir and sajid sir said this postion is urgent"
      },
      {
        "id": "vlog-vac-7-3",
        "entityType": "vacancy",
        "entityId": "vac-7",
        "timestamp": "2026-01-06T09:00:00.000Z",
        "formattedDate": "24.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Sajid sir and Piyush sir said these positions will overlap as we have less no of employess in DC operations team"
      },
      {
        "id": "vlog-vac-7-4",
        "entityType": "vacancy",
        "entityId": "vac-7",
        "timestamp": "2026-01-06T09:00:00.000Z",
        "formattedDate": "21.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "did not get any response from Sajid sir and Piyush sir"
      },
      {
        "id": "vlog-vac-7-5",
        "entityType": "vacancy",
        "entityId": "vac-7",
        "timestamp": "2026-01-06T09:00:00.000Z",
        "formattedDate": "18.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Shared a mail with Piyush sir and Sajid sir for discussion"
      },
      {
        "id": "vlog-vac-7-6",
        "entityType": "vacancy",
        "entityId": "vac-7",
        "timestamp": "2026-01-06T09:00:00.000Z",
        "formattedDate": "16.02.26",
        "initials": "VM",
        "authorName": "VM",
        "note": "Confusion among Service Engineer, Operations Executive/ Project Engineer and Site Engineer Positions. Need clarity from Piyush Ji."
      }
    ],
    "isSample": true,
    "createdAt": "2026-01-06T09:00:00.000Z",
    "updatedAt": "2026-01-06T09:00:00.000Z"
  },
  {
    "id": "vac-8",
    "vacancyCode": "VC-008",
    "position": "Site Technician",
    "functionName": "DC",
    "location": null,
    "startDate": "2026-09-25",
    "totalVacancies": 1,
    "reportingTo": "Sajid Hussain",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "Active",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "18-25K",
    "progress": {
      "jd": {
        "status": "Not Started",
        "note": ""
      },
      "sourcing": {
        "status": "Not Started",
        "note": ""
      },
      "pruning": {
        "status": "Not Started",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Not Started",
        "note": ""
      },
      "offer": {
        "status": "Not Started",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-8-1",
        "entityType": "vacancy",
        "entityId": "vac-8",
        "timestamp": "2026-09-25T09:00:00.000Z",
        "formattedDate": "14.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Deepak Vishwkarma has joined today 5 poitions are still open"
      }
    ],
    "isSample": true,
    "createdAt": "2026-09-25T09:00:00.000Z",
    "updatedAt": "2026-09-25T09:00:00.000Z"
  },
  {
    "id": "vac-9",
    "vacancyCode": "VC-009",
    "position": "HVAC Tender Executive",
    "functionName": "HVAC",
    "location": null,
    "startDate": "2026-10-31",
    "totalVacancies": 4,
    "reportingTo": "Zishan Khan",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "Active",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "18-25K",
    "progress": {
      "jd": {
        "status": "Not Started",
        "note": ""
      },
      "sourcing": {
        "status": "Not Started",
        "note": ""
      },
      "pruning": {
        "status": "Not Started",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Not Started",
        "note": ""
      },
      "offer": {
        "status": "Not Started",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-9-1",
        "entityType": "vacancy",
        "entityId": "vac-9",
        "timestamp": "2026-10-31T09:00:00.000Z",
        "formattedDate": "14.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Posted free job post on Naukri and received 26 applications need to purne them"
      }
    ],
    "isSample": true,
    "createdAt": "2026-10-31T09:00:00.000Z",
    "updatedAt": "2026-10-31T09:00:00.000Z"
  },
  {
    "id": "vac-10",
    "vacancyCode": "VC-010",
    "position": "Operations Executive/Site Engineer",
    "functionName": "HVAC",
    "location": null,
    "startDate": "2026-11-03",
    "totalVacancies": 4,
    "reportingTo": "Zishan Khan",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "Active",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "18-25K",
    "progress": {
      "jd": {
        "status": "Not Started",
        "note": ""
      },
      "sourcing": {
        "status": "Not Started",
        "note": ""
      },
      "pruning": {
        "status": "Not Started",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Not Started",
        "note": ""
      },
      "offer": {
        "status": "Not Started",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-10-1",
        "entityType": "vacancy",
        "entityId": "vac-10",
        "timestamp": "2026-11-03T09:00:00.000Z",
        "formattedDate": "27.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Shared 3 interested candidate with Arjun sir"
      },
      {
        "id": "vlog-vac-10-2",
        "entityType": "vacancy",
        "entityId": "vac-10",
        "timestamp": "2026-11-03T09:00:00.000Z",
        "formattedDate": "14.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Position reponed"
      },
      {
        "id": "vlog-vac-10-3",
        "entityType": "vacancy",
        "entityId": "vac-10",
        "timestamp": "2026-11-03T09:00:00.000Z",
        "formattedDate": "29.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "MD Rabbani joined on 23rd Jan. 2026 through Abdul Kalam's reference."
      },
      {
        "id": "vlog-vac-10-4",
        "entityType": "vacancy",
        "entityId": "vac-10",
        "timestamp": "2026-11-03T09:00:00.000Z",
        "formattedDate": "03.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "I asked Zisahan sir about no of opening , he said we don't need more candidates, heance this position is closed"
      },
      {
        "id": "vlog-vac-10-5",
        "entityType": "vacancy",
        "entityId": "vac-10",
        "timestamp": "2026-11-03T09:00:00.000Z",
        "formattedDate": "28.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "MD Rabbani has joined, need to confirm the number of openings"
      },
      {
        "id": "vlog-vac-10-6",
        "entityType": "vacancy",
        "entityId": "vac-10",
        "timestamp": "2026-11-03T09:00:00.000Z",
        "formattedDate": "27.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "MK; MD Rabbani has joined"
      }
    ],
    "isSample": true,
    "createdAt": "2026-11-03T09:00:00.000Z",
    "updatedAt": "2026-11-03T09:00:00.000Z"
  },
  {
    "id": "vac-11",
    "vacancyCode": "VC-011",
    "position": "Site Engineer/Project Engineer",
    "functionName": "DC",
    "location": null,
    "startDate": "2026-01-21",
    "totalVacancies": 1,
    "reportingTo": "Sajid Hussain",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "Active",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "30K-60K",
    "progress": {
      "jd": {
        "status": "Not Started",
        "note": ""
      },
      "sourcing": {
        "status": "Not Started",
        "note": ""
      },
      "pruning": {
        "status": "Not Started",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Not Started",
        "note": ""
      },
      "offer": {
        "status": "Not Started",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-11-1",
        "entityType": "vacancy",
        "entityId": "vac-11",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "16.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Aman has joined today"
      },
      {
        "id": "vlog-vac-11-2",
        "entityType": "vacancy",
        "entityId": "vac-11",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "14.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Two candidates are shortlisted for this role Aman and Deepak kumar, Deepak kumar has joined and Aman will join on 16th Nov 2026, Need to confirm if more hiring needs to be done"
      },
      {
        "id": "vlog-vac-11-3",
        "entityType": "vacancy",
        "entityId": "vac-11",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "25.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Sourced 9 Cvs from Naukri and also posted job in different WA job groups"
      },
      {
        "id": "vlog-vac-11-4",
        "entityType": "vacancy",
        "entityId": "vac-11",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "10.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "11 candidates are in pipeline"
      },
      {
        "id": "vlog-vac-11-5",
        "entityType": "vacancy",
        "entityId": "vac-11",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "03.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Piyush sir shared 2 cvs, 1 is interested and shared with Sajid sir"
      },
      {
        "id": "vlog-vac-11-6",
        "entityType": "vacancy",
        "entityId": "vac-11",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "05.06.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Sajid sir said one position is still open"
      }
    ],
    "isSample": true,
    "createdAt": "2026-01-21T09:00:00.000Z",
    "updatedAt": "2026-01-21T09:00:00.000Z"
  },
  {
    "id": "vac-12",
    "vacancyCode": "VC-012",
    "position": "Operations Executive- DC",
    "functionName": "DC",
    "location": null,
    "startDate": "2026-01-21",
    "totalVacancies": 2,
    "reportingTo": "Sajid Khan",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "Active",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "25K-50K",
    "progress": {
      "jd": {
        "status": "Not Started",
        "note": ""
      },
      "sourcing": {
        "status": "Not Started",
        "note": ""
      },
      "pruning": {
        "status": "Not Started",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Not Started",
        "note": ""
      },
      "offer": {
        "status": "Not Started",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-12-1",
        "entityType": "vacancy",
        "entityId": "vac-12",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "28.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Offer letter shared to Ayushi, one position still open"
      },
      {
        "id": "vlog-vac-12-2",
        "entityType": "vacancy",
        "entityId": "vac-12",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "14.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "2 Postions are open again as existing employees has resigned"
      },
      {
        "id": "vlog-vac-12-3",
        "entityType": "vacancy",
        "entityId": "vac-12",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "07.08.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Aditya has joined, two position closed"
      },
      {
        "id": "vlog-vac-12-4",
        "entityType": "vacancy",
        "entityId": "vac-12",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "25.07.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Documentation mail shared with Aditya"
      },
      {
        "id": "vlog-vac-12-5",
        "entityType": "vacancy",
        "entityId": "vac-12",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "24.07.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Aditya is shortlisted for the role of operation executive"
      },
      {
        "id": "vlog-vac-12-6",
        "entityType": "vacancy",
        "entityId": "vac-12",
        "timestamp": "2026-01-21T09:00:00.000Z",
        "formattedDate": "23.07.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Scheduled interview of one interested candidate with sajid sir for thursaday(23.07.26), 17 candidates are in pipeline"
      }
    ],
    "isSample": true,
    "createdAt": "2026-01-21T09:00:00.000Z",
    "updatedAt": "2026-01-21T09:00:00.000Z"
  },
  {
    "id": "vac-13",
    "vacancyCode": "VC-013",
    "position": "Assistant Manager-Accounts Payable",
    "functionName": "F&A",
    "location": null,
    "startDate": "2026-11-14",
    "totalVacancies": 1,
    "reportingTo": "Imran Raza",
    "salaryMin": null,
    "salaryMax": null,
    "salaryPeriod": "Per Month",
    "status": "Active",
    "jdStatus": "Finalized",
    "jdFileName": null,
    "assignedHr": "Mamta (MK - HR)",
    "initialRemarks": "25K-35K/ 3 LPA-4.20LPA\n4.80 LPA (New Budget)",
    "progress": {
      "jd": {
        "status": "Not Started",
        "note": ""
      },
      "sourcing": {
        "status": "Not Started",
        "note": ""
      },
      "pruning": {
        "status": "Not Started",
        "note": ""
      },
      "enrollmentAndScreening": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithCandidates": {
        "status": "Not Started",
        "note": ""
      },
      "coordinationWithHiringManagers": {
        "status": "Not Started",
        "note": ""
      },
      "offer": {
        "status": "Not Started",
        "note": ""
      }
    },
    "searchStrings": {
      "keywords": "",
      "booleanQuery": "",
      "experience": "",
      "location": "",
      "salary": "",
      "departmentAndRole": "",
      "industry": "",
      "company": "",
      "designation": "",
      "education": "",
      "dAndI": ""
    },
    "activityLog": [
      {
        "id": "vlog-vac-13-1",
        "entityType": "vacancy",
        "entityId": "vac-13",
        "timestamp": "2026-11-14T09:00:00.000Z",
        "formattedDate": "14.11.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Postition reopend as existing employee resigned"
      },
      {
        "id": "vlog-vac-13-2",
        "entityType": "vacancy",
        "entityId": "vac-13",
        "timestamp": "2026-11-14T09:00:00.000Z",
        "formattedDate": "14.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Ghanshayama has joined"
      },
      {
        "id": "vlog-vac-13-3",
        "entityType": "vacancy",
        "entityId": "vac-13",
        "timestamp": "2026-11-14T09:00:00.000Z",
        "formattedDate": "13.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Shared offer letter with Ghanshayama, she will join on 14th March 2026"
      },
      {
        "id": "vlog-vac-13-4",
        "entityType": "vacancy",
        "entityId": "vac-13",
        "timestamp": "2026-11-14T09:00:00.000Z",
        "formattedDate": "12.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Piyush sir asked me to offer 26K, but Ghanshayama is asking for 28 K only, need to discuss with Imran sir and Piyush sir"
      },
      {
        "id": "vlog-vac-13-5",
        "entityType": "vacancy",
        "entityId": "vac-13",
        "timestamp": "2026-11-14T09:00:00.000Z",
        "formattedDate": "11.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Spoke with Ghanshyama she is interested, need to share offer letter for 28K"
      },
      {
        "id": "vlog-vac-13-6",
        "entityType": "vacancy",
        "entityId": "vac-13",
        "timestamp": "2026-11-14T09:00:00.000Z",
        "formattedDate": "10.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Piyush sir asked me to call Ghanshyama and ask her if she is still interested or not"
      }
    ],
    "isSample": true,
    "createdAt": "2026-11-14T09:00:00.000Z",
    "updatedAt": "2026-11-14T09:00:00.000Z"
  }
];

export const SAMPLE_CANDIDATES: Candidate[] = [
  {
    "id": "cand-1",
    "candidateCode": "RC-001",
    "vacancyId": "vac-1",
    "appliedRole": "A/c. Exe. - Payable",
    "source": "LinkedIn",
    "referrer": null,
    "startDate": "2025-12-18",
    "candidateName": "RACHITA GUPTA",
    "contactNo": "9971098133",
    "email": "rachitagupta.vk18@gmail.com",
    "employer": "Wtvision Solutions Pvt. Ltd.",
    "designation": "Accounts Executive",
    "companyTurnover": null,
    "annualSalary": null,
    "experience": null,
    "education": null,
    "currentLocation": null,
    "preferredLocation": null,
    "cvFileName": null,
    "initialNote": null,
    "assignedHr": "Mamta (MK - HR)",
    "assignedTl": null,
    "currentStatus": "Interested",
    "stageBucket": "Screening / Outreach",
    "nextAction": "",
    "isClosed": false,
    "screening": {
      "primaryRelevance": 3,
      "secondaryRelevance": 3,
      "overallScore": 3.0,
      "decision": "Pruning Cleared",
      "remarks": "",
      "updatedAt": "2025-12-18T10:00:00.000Z",
      "updatedBy": "Mamta (MK - HR)"
    },
    "callLogs": [],
    "interviews": [],
    "offer": null,
    "joining": null,
    "closure": null,
    "messagesSent": [],
    "activityLog": [
      {
        "id": "clog-cand-1-1",
        "entityType": "candidate",
        "entityId": "cand-1",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "25.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "handling accounts payable on tally, CS:4 LPA, ES:6 LPA, NP: 30 days"
      },
      {
        "id": "clog-cand-1-2",
        "entityType": "candidate",
        "entityId": "cand-1",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "24.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "did not pick up the call NR msg sent"
      },
      {
        "id": "clog-cand-1-3",
        "entityType": "candidate",
        "entityId": "cand-1",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "17.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "she asked me call her after half n hour, CB msg sent"
      },
      {
        "id": "clog-cand-1-4",
        "entityType": "candidate",
        "entityId": "cand-1",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "17.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Intro msg sent"
      },
      {
        "id": "clog-cand-1-5",
        "entityType": "candidate",
        "entityId": "cand-1",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "16.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "A/c. Payable - No  | Inventory Management - Yes  | Tally - Yes"
      },
      {
        "id": "clog-cand-1-6",
        "entityType": "candidate",
        "entityId": "cand-1",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "18.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Stability - Stable candidate"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-18T10:00:00.000Z",
    "updatedAt": "2025-12-18T10:00:00.000Z"
  },
  {
    "id": "cand-2",
    "candidateCode": "RC-002",
    "vacancyId": "vac-1",
    "appliedRole": "A/c. Exe. - Payable",
    "source": "Direct Contact",
    "referrer": null,
    "startDate": "2025-12-18",
    "candidateName": "Shikha",
    "contactNo": "9310353058",
    "email": "mundeyshikha019@gmail.com",
    "employer": "M/s. East India Udyog Ltd",
    "designation": "Account Executive",
    "companyTurnover": null,
    "annualSalary": null,
    "experience": null,
    "education": null,
    "currentLocation": null,
    "preferredLocation": null,
    "cvFileName": null,
    "initialNote": null,
    "assignedHr": "Mamta (MK - HR)",
    "assignedTl": null,
    "currentStatus": "Interested",
    "stageBucket": "Screening / Outreach",
    "nextAction": "",
    "isClosed": false,
    "screening": {
      "primaryRelevance": 2,
      "secondaryRelevance": 3,
      "overallScore": 2.5,
      "decision": "Pruning Cleared",
      "remarks": "",
      "updatedAt": "2025-12-18T10:00:00.000Z",
      "updatedBy": "Mamta (MK - HR)"
    },
    "callLogs": [],
    "interviews": [],
    "offer": null,
    "joining": null,
    "closure": null,
    "messagesSent": [],
    "activityLog": [
      {
        "id": "clog-cand-2-1",
        "entityType": "candidate",
        "entityId": "cand-2",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "10.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Did not came for the interview"
      },
      {
        "id": "clog-cand-2-2",
        "entityType": "candidate",
        "entityId": "cand-2",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "26.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Interview call letter shared for saturday"
      },
      {
        "id": "clog-cand-2-3",
        "entityType": "candidate",
        "entityId": "cand-2",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "23.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "CV shared with Imran sir"
      },
      {
        "id": "clog-cand-2-4",
        "entityType": "candidate",
        "entityId": "cand-2",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "17.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "CV shortlisted msg sent"
      },
      {
        "id": "clog-cand-2-5",
        "entityType": "candidate",
        "entityId": "cand-2",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "13.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Called me back she is currently handling accounts payable on tally, CS: 35K, ES:25% Hike: NP: 30 days"
      },
      {
        "id": "clog-cand-2-6",
        "entityType": "candidate",
        "entityId": "cand-2",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "13.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "She texted on WA she is interested, but I called her and she did not pick up the call NR msg sent"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-18T10:00:00.000Z",
    "updatedAt": "2025-12-18T10:00:00.000Z"
  },
  {
    "id": "cand-3",
    "candidateCode": "RC-003",
    "vacancyId": "vac-1",
    "appliedRole": "A/c. Exe. - Payable",
    "source": "Direct Contact",
    "referrer": null,
    "startDate": "2025-12-18",
    "candidateName": "Lalit Mohan",
    "contactNo": "9582277680",
    "email": "gusainlalit2002@gmail.com",
    "employer": "Startup Movers Pvt Ltd",
    "designation": "Assistant Accountant Executive",
    "companyTurnover": null,
    "annualSalary": null,
    "experience": null,
    "education": null,
    "currentLocation": null,
    "preferredLocation": null,
    "cvFileName": null,
    "initialNote": null,
    "assignedHr": "Mamta (MK - HR)",
    "assignedTl": null,
    "currentStatus": "Interested",
    "stageBucket": "Screening / Outreach",
    "nextAction": "",
    "isClosed": false,
    "screening": {
      "primaryRelevance": 3,
      "secondaryRelevance": 3,
      "overallScore": 3.0,
      "decision": "Pruning Cleared",
      "remarks": "",
      "updatedAt": "2025-12-18T10:00:00.000Z",
      "updatedBy": "Mamta (MK - HR)"
    },
    "callLogs": [],
    "interviews": [],
    "offer": null,
    "joining": null,
    "closure": null,
    "messagesSent": [],
    "activityLog": [
      {
        "id": "clog-cand-3-1",
        "entityType": "candidate",
        "entityId": "cand-3",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "24.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Imran sir rejected him, Imran sir said he does not have exp in tally"
      },
      {
        "id": "clog-cand-3-2",
        "entityType": "candidate",
        "entityId": "cand-3",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "24.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Came for the interview"
      },
      {
        "id": "clog-cand-3-3",
        "entityType": "candidate",
        "entityId": "cand-3",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "23.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Interview call letter shared for tuesday"
      },
      {
        "id": "clog-cand-3-4",
        "entityType": "candidate",
        "entityId": "cand-3",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "21.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Spoke with him he is using tally and handling A/Cs Payable as well, CS: 30k in hand, ES: 40k in hand, NP: 30 Days"
      },
      {
        "id": "clog-cand-3-5",
        "entityType": "candidate",
        "entityId": "cand-3",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "18.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "intro msg sent"
      },
      {
        "id": "clog-cand-3-6",
        "entityType": "candidate",
        "entityId": "cand-3",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "18.02.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "A/c. Payable - Yes  | Inventory Management - no  | Tally - Yes"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-18T10:00:00.000Z",
    "updatedAt": "2025-12-18T10:00:00.000Z"
  },
  {
    "id": "cand-4",
    "candidateCode": "RC-004",
    "vacancyId": "vac-1",
    "appliedRole": "A/c. Exe. - Payable",
    "source": "Employee Referral",
    "referrer": "Sajid Sir",
    "startDate": "2025-12-18",
    "candidateName": "Suhail Khan",
    "contactNo": "8383979990",
    "email": "skhan.kd@gmail.com",
    "employer": "SMART JOULES PVT. LTD.",
    "designation": "Accounts Executive",
    "companyTurnover": null,
    "annualSalary": null,
    "experience": null,
    "education": null,
    "currentLocation": null,
    "preferredLocation": null,
    "cvFileName": null,
    "initialNote": null,
    "assignedHr": "Mamta (MK - HR)",
    "assignedTl": null,
    "currentStatus": "Not Interested",
    "stageBucket": "Closed",
    "nextAction": "",
    "isClosed": true,
    "screening": {
      "primaryRelevance": 3,
      "secondaryRelevance": 3,
      "overallScore": 3.0,
      "decision": "Pruning Cleared",
      "remarks": "",
      "updatedAt": "2025-12-18T10:00:00.000Z",
      "updatedBy": "Mamta (MK - HR)"
    },
    "callLogs": [],
    "interviews": [],
    "offer": null,
    "joining": null,
    "closure": {
      "finalStatus": "Not Interested",
      "closureDate": "2025-12-18",
      "reason": "",
      "updatedBy": "Mamta (MK - HR)"
    },
    "messagesSent": [],
    "activityLog": [
      {
        "id": "clog-cand-4-1",
        "entityType": "candidate",
        "entityId": "cand-4",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "13.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Called him, Recently joined somewhere else, NI Msg sent"
      },
      {
        "id": "clog-cand-4-2",
        "entityType": "candidate",
        "entityId": "cand-4",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "12.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Intro msg sent"
      },
      {
        "id": "clog-cand-4-3",
        "entityType": "candidate",
        "entityId": "cand-4",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "09.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "A/c. Payable - Yes | Inventory Management - Yes | Tally - Yes"
      },
      {
        "id": "clog-cand-4-4",
        "entityType": "candidate",
        "entityId": "cand-4",
        "timestamp": "2025-12-18T10:00:00.000Z",
        "formattedDate": "18.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Stability - Stable candidate"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-18T10:00:00.000Z",
    "updatedAt": "2025-12-18T10:00:00.000Z"
  },
  {
    "id": "cand-5",
    "candidateCode": "RC-005",
    "vacancyId": "vac-6",
    "appliedRole": "Tender (Exe./ A.M.) -UPS",
    "source": "Naukri Resdex",
    "referrer": null,
    "startDate": "2025-12-17",
    "candidateName": "Aditi Gupta",
    "contactNo": "9568804582",
    "email": "guptaaditi3010@gmail.com",
    "employer": "Ntpc School Of Business",
    "designation": "Associate Manager",
    "companyTurnover": null,
    "annualSalary": 950000,
    "experience": 1.6,
    "education": "B.com",
    "currentLocation": "Noida",
    "preferredLocation": "Ranchi,delhi / Ncr,noida,gurugram",
    "cvFileName": null,
    "initialNote": null,
    "assignedHr": "Mamta (MK - HR)",
    "assignedTl": null,
    "currentStatus": "Pruning - Cleared",
    "stageBucket": "Screening / Outreach",
    "nextAction": "",
    "isClosed": false,
    "screening": {
      "primaryRelevance": 3,
      "secondaryRelevance": 2,
      "overallScore": 2.5,
      "decision": "Pruning Cleared",
      "remarks": "",
      "updatedAt": "2025-12-17T10:00:00.000Z",
      "updatedBy": "Mamta (MK - HR)"
    },
    "callLogs": [],
    "interviews": [],
    "offer": null,
    "joining": null,
    "closure": null,
    "messagesSent": [],
    "activityLog": [
      {
        "id": "clog-cand-5-1",
        "entityType": "candidate",
        "entityId": "cand-5",
        "timestamp": "2025-12-17T10:00:00.000Z",
        "formattedDate": "02.01.26",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Direct Candidate, handling similar responsibilities, Have exp in BESS, Stable candidate, High CTC, Can give references"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-17T10:00:00.000Z",
    "updatedAt": "2025-12-17T10:00:00.000Z"
  },
  {
    "id": "cand-6",
    "candidateCode": "RC-006",
    "vacancyId": "vac-2",
    "appliedRole": "Front Office & Admin Executive",
    "source": "Naukri Resdex",
    "referrer": null,
    "startDate": "2025-12-04",
    "candidateName": "Sanjana Kumari",
    "contactNo": "7323016720",
    "email": "sanjanamahto2534@gmail.com",
    "employer": "Shri Nursing Home",
    "designation": "Executive Receptionist",
    "companyTurnover": null,
    "annualSalary": 240000,
    "experience": 2.3,
    "education": null,
    "currentLocation": null,
    "preferredLocation": null,
    "cvFileName": null,
    "initialNote": null,
    "assignedHr": "Mamta (MK - HR)",
    "assignedTl": null,
    "currentStatus": "Interested",
    "stageBucket": "Screening / Outreach",
    "nextAction": "",
    "isClosed": false,
    "screening": {
      "primaryRelevance": 3,
      "secondaryRelevance": 3,
      "overallScore": 3.0,
      "decision": "Pruning Cleared",
      "remarks": "",
      "updatedAt": "2025-12-04T10:00:00.000Z",
      "updatedBy": "Mamta (MK - HR)"
    },
    "callLogs": [],
    "interviews": [],
    "offer": null,
    "joining": null,
    "closure": null,
    "messagesSent": [],
    "activityLog": [
      {
        "id": "clog-cand-6-1",
        "entityType": "candidate",
        "entityId": "cand-6",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "11.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "She left her job as she got offer from her last company (DTDC Franchisee). but could not join due to her exams (last sem), also Not avilable for VC till January."
      },
      {
        "id": "clog-cand-6-2",
        "entityType": "candidate",
        "entityId": "cand-6",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "11.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Putting her on hold need to call again and ask for the actual reason for job change, call back today (11.12.25)"
      },
      {
        "id": "clog-cand-6-3",
        "entityType": "candidate",
        "entityId": "cand-6",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "10.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "WA message sent. Good comm, CS: 18K, ES: 25K, Left last job in dec 2025 for her exams. Pursing PG from Bihar. can come for F2F in january"
      },
      {
        "id": "clog-cand-6-4",
        "entityType": "candidate",
        "entityId": "cand-6",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "08.12.25",
        "initials": "VM",
        "authorName": "VM",
        "note": "I've improved her rating from 2* to 3*. Relevant. Working in current employment for the last 1.8 years."
      },
      {
        "id": "clog-cand-6-5",
        "entityType": "candidate",
        "entityId": "cand-6",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "06.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Stable Candidate.Total Work Exp 2.5 Years, Major Exp is in billing"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-04T10:00:00.000Z",
    "updatedAt": "2025-12-04T10:00:00.000Z"
  },
  {
    "id": "cand-7",
    "candidateCode": "RC-007",
    "vacancyId": "vac-2",
    "appliedRole": "Front Office & Admin Executive",
    "source": "Employee Referral",
    "referrer": null,
    "startDate": "2025-12-04",
    "candidateName": "Bhavna Yadgour",
    "contactNo": "9650364945",
    "email": "bhavnayadgour@gmail.com",
    "employer": "Nam Securities Ltd",
    "designation": "Office Assistant & Receptionist",
    "companyTurnover": null,
    "annualSalary": 240000,
    "experience": 4.0,
    "education": null,
    "currentLocation": null,
    "preferredLocation": null,
    "cvFileName": null,
    "initialNote": null,
    "assignedHr": "Mamta (MK - HR)",
    "assignedTl": null,
    "currentStatus": "Perpetually Not Reachable",
    "stageBucket": "Closed",
    "nextAction": "",
    "isClosed": true,
    "screening": {
      "primaryRelevance": 4,
      "secondaryRelevance": 3,
      "overallScore": 3.5,
      "decision": "Pruning Cleared",
      "remarks": "",
      "updatedAt": "2025-12-04T10:00:00.000Z",
      "updatedBy": "Mamta (MK - HR)"
    },
    "callLogs": [],
    "interviews": [],
    "offer": null,
    "joining": null,
    "closure": {
      "finalStatus": "Perpetually Not Reachable",
      "closureDate": "2025-12-04",
      "reason": "",
      "updatedBy": "Mamta (MK - HR)"
    },
    "messagesSent": [],
    "activityLog": [
      {
        "id": "clog-cand-7-1",
        "entityType": "candidate",
        "entityId": "cand-7",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "10.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "She is not using whatsapp on thie given phone number. Email sent with JD. Number does not exist"
      },
      {
        "id": "clog-cand-7-2",
        "entityType": "candidate",
        "entityId": "cand-7",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "08.12.25",
        "initials": "VM",
        "authorName": "VM",
        "note": "She lives at Badarpur but works in Connaught Place. Location will be a tactical advantage."
      },
      {
        "id": "clog-cand-7-3",
        "entityType": "candidate",
        "entityId": "cand-7",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "06.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Stable Candidate, Gap of two months Sept 2022-Oct 2022"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-04T10:00:00.000Z",
    "updatedAt": "2025-12-04T10:00:00.000Z"
  },
  {
    "id": "cand-8",
    "candidateCode": "RC-008",
    "vacancyId": "vac-2",
    "appliedRole": "Front Office & Admin Executive",
    "source": "Naukri Resdex",
    "referrer": null,
    "startDate": "2025-12-04",
    "candidateName": "Gunjan Gupta",
    "contactNo": "9650286095",
    "email": "guptagunjan1207@gmail.com",
    "employer": "Medicheck Hospital",
    "designation": "Front Desk Receptionist",
    "companyTurnover": null,
    "annualSalary": 200000,
    "experience": 1.3,
    "education": null,
    "currentLocation": null,
    "preferredLocation": null,
    "cvFileName": null,
    "initialNote": null,
    "assignedHr": "Mamta (MK - HR)",
    "assignedTl": null,
    "currentStatus": "Not Interested",
    "stageBucket": "Closed",
    "nextAction": "",
    "isClosed": true,
    "screening": {
      "primaryRelevance": 3,
      "secondaryRelevance": 3,
      "overallScore": 3.0,
      "decision": "Pruning Cleared",
      "remarks": "",
      "updatedAt": "2025-12-04T10:00:00.000Z",
      "updatedBy": "Mamta (MK - HR)"
    },
    "callLogs": [],
    "interviews": [],
    "offer": null,
    "joining": null,
    "closure": {
      "finalStatus": "Not Interested",
      "closureDate": "2025-12-04",
      "reason": "",
      "updatedBy": "Mamta (MK - HR)"
    },
    "messagesSent": [],
    "activityLog": [
      {
        "id": "clog-cand-8-1",
        "entityType": "candidate",
        "entityId": "cand-8",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "13.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Called her not looking for job change, NI msg sent"
      },
      {
        "id": "clog-cand-8-2",
        "entityType": "candidate",
        "entityId": "cand-8",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "12.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "called her, call was busy"
      },
      {
        "id": "clog-cand-8-3",
        "entityType": "candidate",
        "entityId": "cand-8",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "11.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Call again after 6 PM today"
      },
      {
        "id": "clog-cand-8-4",
        "entityType": "candidate",
        "entityId": "cand-8",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "10.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "WA message sent. Not reachable, Msg sent"
      },
      {
        "id": "clog-cand-8-5",
        "entityType": "candidate",
        "entityId": "cand-8",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "08.12.25",
        "initials": "VM",
        "authorName": "VM",
        "note": "Ok. 2 years exp. In a hospital. CV not attached."
      },
      {
        "id": "clog-cand-8-6",
        "entityType": "candidate",
        "entityId": "cand-8",
        "timestamp": "2025-12-04T10:00:00.000Z",
        "formattedDate": "06.12.25",
        "initials": "MK",
        "authorName": "Mamta (MK - HR)",
        "note": "Stable candidate, Pursuning B.Com from open university"
      }
    ],
    "isSample": true,
    "createdAt": "2025-12-04T10:00:00.000Z",
    "updatedAt": "2025-12-04T10:00:00.000Z"
  }
];

export const SAMPLE_REFERRALS: Referral[] = [
  {
    "id": "ref-1",
    "candidateId": "cand-4",
    "candidateCode": "RC-004",
    "candidateName": "Suhail Khan",
    "appliedRole": "A/c. Exe. - Payable",
    "referrer": "Sajid Sir",
    "referralAmount": null,
    "joiningDate": null,
    "paymentDueDate": null,
    "paymentStatus": "Pending",
    "paymentDate": null,
    "remarks": null,
    "isSample": true,
    "updatedAt": "2025-12-18T10:00:00.000Z"
  },
  {
    "id": "ref-2",
    "candidateId": "cand-7",
    "candidateCode": "RC-007",
    "candidateName": "Bhavna Yadgour",
    "appliedRole": "Front Office & Admin Executive",
    "referrer": "N.A.",
    "referralAmount": null,
    "joiningDate": null,
    "paymentDueDate": null,
    "paymentStatus": "Pending",
    "paymentDate": null,
    "remarks": null,
    "isSample": true,
    "updatedAt": "2025-12-04T10:00:00.000Z"
  }
];

export const SAMPLE_WHATSAPP_TEMPLATES: WhatsAppTemplate[] = [
  {
    "id": "tpl-1",
    "title": "Yet To Speak With",
    "targetStatus": "Pruning Cleared",
    "body": "Hi [Candidate Name],\n\nI\u2019m Mamta from *Volks Energie Pvt. Ltd.*, a fast-growing EPC company in *HVAC & Solar projects*, based on Mathura Road, Delhi. We came across your profile on a job portal while searching for suitable candidates for the *[Job Title]* position. Please note this is a 6 days/week office based role.\n\nFor more details about us, visit https://volksenergie.in/. The Job Description is attached for your reference.\nI\u2019ll call you shortly to discuss this opportunity.\n\nRegards,\nMamta Karwasra\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-2",
    "title": "Asking for Salary Budget",
    "targetStatus": "Interested",
    "body": "Hi [Candidate Name],\n\nThe salary will depend on the selected candidate\u2019s current compensation, performance level, and overall fit for the role. We do offer a competitive increase for the right candidate. We encourage candidates to take an informed decision based on the industry, company, career prospects, culture, and overall alignment \u2014 not compensation alone.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-3",
    "title": "Call Back \u2014 Call Back 1",
    "targetStatus": "Call Back",
    "body": "Hi [Candidate Name],\nAs you requested, I will call you on [Day/Date] at [Time] regarding the [Job Title] role at Volks Energie.\nIf you are free earlier, please feel free to call me back within office hours.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-4",
    "title": "Call Back \u2014 Call Back 2",
    "targetStatus": "Call Back",
    "body": "Hi [Candidate Name],\nAs per your request, I tried calling you again regarding the [Job Title] role at Volks Energie.\nSince timelines are tight, I request you to call back within office hours at your earliest convenience.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-5",
    "title": "Call Back \u2014 Call Back 3",
    "targetStatus": "Call Back",
    "body": "Hi [Candidate Name],\nI have tried reaching you multiple times regarding the [Job Title] role at Volks Energie.\nIf I don\u2019t hear from you this time, I will assume you\u2019d prefer to pass on this opportunity for now, and we can stay in touch for future openings.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-6",
    "title": "Call Back \u2014 Not Reachable 1",
    "targetStatus": "Call Back",
    "body": "Hi [Candidate Name],\nI tried reaching you for the [Job Title] role at Volks Energie. I guess you were occupied.\nPlease call me back within office hours when you are free.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-7",
    "title": "Call Back \u2014 Not Reachable 2",
    "targetStatus": "Call Back",
    "body": "Hi [Candidate Name],\nI tried again to connect with you regarding the [Job Title] role at Volks Energie, but I guess you were busy.\nSince timelines are moving fast, please call me back within office hours at your earliest convenience.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-8",
    "title": "Call Back \u2014 Time not confirmed",
    "targetStatus": "Call Back",
    "body": "Hi [Candidate Name],\nAs you requested, I will call you after sometime regarding the [Job Title] role at Volks Energie.\nIf you are free earlier, please feel free to call me back within office hours.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-9",
    "title": "Call Back \u2014 Candidate said that he/ she will call you",
    "targetStatus": "Call Back",
    "body": "Hi [Candidate Name],\nAs you requested, I\u2019ll wait for your call back regarding the [Job Title] role at Volks Energie. If it\u2019s more convenient, you may also confirm a suitable time for me to reach out to you.\n\nRegards,\nMamta Karwasra \nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-10",
    "title": "Perpetually Not Reachable \u2014 Linkedin Mail",
    "targetStatus": "Perpetually Not Reachable",
    "body": "Hi [Candidate Name],\nI\u2019m [HR Executive Name] from Volks Energie Pvt. Ltd., a fast-growing EPC company in HVAC & Solar projects, based in Delhi NCR. We are considering your profile for the role of [Job Title].\nFor more details about us, please visit: https://volksenergie.in/. The Job Description is also attached for your reference.\nPlease call me at [HR Executive's Ph. No.] or share your phone number to discuss this opportunity.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-11",
    "title": "Not Interested",
    "targetStatus": "Not Interested",
    "body": "Hi [Candidate Name],\nThank you for taking the time to hear about the [Job Title] role at Volks Energie. I understand you\u2019re not looking to explore this opportunity at the moment.\n\nIt would be helpful if you could share references from your professional network who may be interested. \n\nRegards,\n[HR Executive Name]\nHR Executive\nPh. No. \nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-12",
    "title": "Semi Interested",
    "targetStatus": "Semi Interested",
    "body": "Hi [Candidate Name],\nThank you for your time to discuss the [Job Title] opportunity at Volks Energie Pvt. Ltd., a fast-growing EPC company in HVAC & Solar projects, based in Delhi NCR. As you mentioned, you\u2019d like to take some more time to think about this role. Please feel free to do so.\nAs agreed, I will call you on [Day/Date] at [Time].\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-13",
    "title": "Semi Interested \u2014 Not Reachable 1",
    "targetStatus": "Semi Interested",
    "body": "Hi [Candidate Name],\nIn our last discussion, you mentioned that you\u2019d like some more time to think about the [Job Title] role at Volks Energie. I tried calling you to confirm your interest and address any queries, but couldn\u2019t connect.\nPlease let me know a convenient time for a brief discussion, or feel free to call me back within office hours.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-14",
    "title": "Semi Interested \u2014 Not Reachable 2",
    "targetStatus": "Semi Interested",
    "body": "Hi [Candidate Name],\nIn our earlier conversation, you mentioned that you\u2019d like some more time to think about the [Job Title] role at Volks Energie.  I have tried reaching you multiple times  to confirm your interest and address any queries, but couldn\u2019t connect.\nIf I don\u2019t hear from you this time, I will assume you\u2019d prefer to pass on this opportunity for now, and we can stay in touch for future openings.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-15",
    "title": "Semi Interested \u2014 Not Interested",
    "targetStatus": "Semi Interested",
    "body": "Hi [Candidate Name],\nThank you for taking the time to hear about the [Job Title] role at Volks Energie. I understand you\u2019re not looking to explore this opportunity at the moment.\nIt would be helpful if you could share references from your professional network who may be interested. \n\nRegards,\n[HR Executive Name]\nHR Executive\nPh. No. \nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-16",
    "title": "Interested \u2014 Call Back for Details",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nGlad to know you\u2019re interested in the [Job Title] role at Volks Energie. As discussed, I need to collect a few quick details to move your application forward. This will take just 10 minutes. As you requested, I will call you on [Day/Date] at [Time].\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-17",
    "title": "Interested \u2014 Not Reachable 1",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nFurther to your confirmation of interest in the [Job Title] role at Volks Energie, I tried calling you to collect a few details required to move your application forward but could not connect.\nPlease let me know a convenient time for a 10-minute discussion, or feel free to call me back within office hours.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/\\",
    "isSample": true
  },
  {
    "id": "tpl-18",
    "title": "Interested \u2014 Not Reachable 2",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nI had reached out a couple of times to collect the details needed to move your application forward for the [Job Title] role at Volks Energie, but haven\u2019t been able to connect with you.\nIf I don\u2019t hear from you this time, I will assume you\u2019d prefer to pass on this opportunity for now, and we can stay in touch for future openings.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-19",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nThank you for confirming your interest in the [Job Title] role at Volks Energie and for sharing your details.\nI will be discussing your profile with the hiring manager and will keep you updated on the progress of your application.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-20",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nThank you for your patience regarding the [Job Title] role at Volks Energie. Your profile has been reviewed, and at this stage we are waiting for further updates from the hiring team.\nI will keep you informed as soon as there is progress, and truly appreciate your continued interest in this opportunity.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-21",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nThank you for confirming your interest in the [Job Title] opportunity at Volks Energie and for sharing your details.\nAfter reviewing your profile against the requirements of the role, we feel that your strengths may not be fully utilized in this position. Therefore, we will not be moving forward with your application for this role.\nYour confidential details will remain in our Talent Bank, and we will reach out to you in the future if we have a more suitable opportunity. Thank you once again for your time and interest in Volks Energie, and we wish you every success in your career ahead.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-22",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nI\u2019m glad to inform you that your profile has been shortlisted for the [Job Title] role at Volks Energie. I expect to receive the interview schedule shortly and will share the details with you as soon as they are confirmed.\nIn the meantime, you may start preparing for the interview, and please feel free to contact me if you have any questions related to the opportunity.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-23",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nI tried calling you to discuss the [Job Title] role at Volks Energie, but I guess you were occupied. The hiring manager has invited you for a [Telephonic / Video / Face-to-Face] interview on [Day/Date] at [Time].\nPlease confirm your availability, and I will schedule it accordingly. You may also call me back within office hours when convenient.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-24",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nI tried reaching you again regarding the [Job Title] role at Volks Energie. The hiring manager has invited you for a [Telephonic / Video / Face-to-Face] interview on [Day/Date] at [Time].\nSince timelines are moving quickly, please confirm your availability at the earliest so that I can schedule it accordingly. You may also call me back within office hours when convenient.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-25",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nI\u2019ve been trying to reach you regarding the [Job Title] role at Volks Energie, and also shared the interview invitation from the hiring manager. Since I haven\u2019t heard back from you despite multiple attempts, I will need to move the process forward with other candidates.\nIf you are still interested, please get in touch within office hours and I\u2019ll be happy to check if we can accommodate you.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-26",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nAs you requested, I will call you back on [Day/Date] at [Time] regarding your upcoming interview for the [Job Title] role at Volks Energie. The hiring manager has invited you for a [Telephonic / Video / Face-to-Face] interview on [Day/Date] at [Time].\nPlease confirm your availability so that I can schedule it accordingly. You may also call me back within office hours if you\u2019d like to connect earlier.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-27",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nAs you requested, I will call you back once more on [Day/Date] at [Time] regarding your upcoming interview for the [Job Title] role at Volks Energie. The hiring manager has invited you for a [Telephonic / Video / Face-to-Face] interview on [Day/Date] at [Time].\nSince timelines are moving quickly, please confirm your availability during our next call so that I can finalize the schedule.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-28",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nI understand you\u2019ve requested another call back regarding the [Job Title] role at Volks Energie. Since I\u2019ve already tried connecting with you several times, I will need to close the loop if I don\u2019t receive your confirmation this time.\nPlease confirm your availability for the proposed interview slot by [Day/Date], or call me back within office hours. If I don\u2019t hear from you, I will assume you are not available to pursue this opportunity further.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-29",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nThank you for letting me know about your decision regarding the [Job Title] role at Volks Energie. While we respect your choice, it would be helpful if you could share the reasons, as this feedback will allow us to improve our process and understand candidate expectations better.\nWe wish you all the best in your career ahead.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-30",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nAs discussed, your interview for the [Job Title] role at Volks Energie is confirmed. The details are as follows:\n\nDay & Date:\nTime:\nMode: [Face-to-Face / Video / Telephonic]\nMeeting ID:\nMeeting PIN:\n\nAddress (for Face-to-Face):\nGoogle Location (for Face-to-Face):\n\nInterviewer(s):\n[Name, Title, LinkedIn Profile]\n[Name, Title, LinkedIn Profile]\nPlease go through the attached Job Description and visit our website https://volksenergie.in/ before your interview.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-31",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nThis is a gentle reminder for your [Face-to-Face / Video / Telephonic] interview for the [Job Title] role at Volks Energie, scheduled on [Day/Date] at [Time].\nI trust you\u2019ve blocked your time and started your preparation. If you need any additional information, please feel free to call me back within office hours.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-32",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nI noticed that you were unable to attend the scheduled interview for the [Job Title] role at Volks Energie today. I tried reaching you but could not connect, and I hope everything is okay at your end.\nSince the hiring manager was expecting you, it\u2019s important that we clarify the situation. Please call me back on priority so that I can update them and discuss the next steps with you.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-33",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nThank you for taking the time to attend the interview for the [Job Title] role at Volks Energie. I will update you on the outcome as soon as I receive feedback from the hiring team.\nI appreciate your patience and understanding in the meantime.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-34",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nThank you for your interest in the [Job Title] role at Volks Energie and for the time you spent in the process. After review, we will not be moving forward as this role may not fully match your strengths.\nYour details will remain in our Talent Bank, and I\u2019ll be happy to reach out if a more suitable opportunity comes up. Wishing you all the best in your career ahead.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-35",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nThis is with regard to your interview for the [Job Title] role at Volks Energie. The hiring team appreciated your strengths and is considering you as one of the possible candidates, but they would like to meet a few more candidates before finalizing the shortlist for the next stage.\nThis process may take some time. I will continue to follow up with the hiring team and will keep you updated on any progress regarding your application.\nThank you for your patience and understanding.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-36",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nI\u2019m glad to inform you that you have been shortlisted for the next round of interviews for the [Job Title] role at Volks Energie. I will share the details of the schedule as soon as I receive them from the hiring team.\nCongratulations on progressing to the next stage, and please feel free to reach out if you have any queries in the meantime.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-37",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nCongratulations! You have been selected for the [Job Title] role at Volks Energie. \ud83c\udf89\nTo proceed with the offer process, I will need your salary details and supporting documents (last 3 months\u2019 salary slips and your most recent increment letter). I\u2019ll be sending you an email shortly with the details.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-38",
    "title": "Interested",
    "targetStatus": "Shortlisted",
    "body": "Hi [Candidate Name],\nThank you for letting me know about your decision regarding the offer for the [Job Title] role at Volks Energie. While I\u2019m of course a little disappointed, I completely respect your choice.\nIt would be helpful if you could share your reasons for declining, as this feedback allows us to better understand candidate expectations. That said, I truly appreciate the time you spent with us through the process and wish you every success in your career.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-39",
    "title": "All remaining Interested (CV Shared - Feedback Awaited/ Shortlisted/ On Hold; Semi Interested & Call Back Candidates; except Back Up (Interviewed - On Hold). When the selected candidate has joined.",
    "targetStatus": "Interested",
    "body": "Hi [Candidate Name],\nThank you for the interest you showed in the [Job Title] role at Volks Energie. I truly appreciate the time you spent in the selection process, and we recognize your talent and achievements.\nThe position has now been filled, so we will not be able to move forward with your application at this stage. However, your details will remain in our confidential Talent Bank, and I will be happy to reach out to you for future opportunities that may better suit your strengths.\nThank you once again for your time and interest, and I wish you every success in your career ahead.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-40",
    "title": "Back Up (Interviewed - On Hold) candidates",
    "targetStatus": "Interested",
    "body": "Hi [Candidate Name],\nThank you once again for your time and interest in the [Job Title] role at Volks Energie. The position has been filled and the selected candidate has already joined.\nThat said, since you were one of the strong contenders, I\u2019d like to stay in touch. If there are any changes, or if a new opportunity arises that matches your profile, I will reach out to you on priority.\nWishing you the very best in your career ahead.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-41",
    "title": "All Interested (CV Shared - Feedback Awaited/ Shortlisted/ On Hold; Interviewed - Feedback Awaited/ On Hold/ Shortlisted; Semi Interested & Call Back Candidates)",
    "targetStatus": "Interested",
    "body": "Hi [Candidate Name],\nThis is with regard to your application for the [Job Title] role at Volks Energie. The position is progressing slowly due to some internal reasons. I am in touch with the hiring team and will keep you updated as soon as I have further information.\nThank you for your patience and understanding.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-42",
    "title": "All Interested (CV Shared - Feedback Awaited/ Shortlisted/ On Hold; Interviewed - Feedback Awaited/ On Hold/ Shortlisted; Semi Interested & Call Back Candidates)",
    "targetStatus": "Interested",
    "body": "Hi [Candidate Name],\nThank you for the interest you showed in the [Job Title] role at Volks Energie. The hiring team has currently put this position on hold.\nYour details will remain in our confidential Talent Bank, and I will reach out to you if this role is re-activated or if a new opportunity comes up that matches your profile.\nThank you once again for your time and interest, and I wish you every success in your career ahead.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  },
  {
    "id": "tpl-43",
    "title": "All Interested (CV Shared - Feedback Awaited/ Shortlisted/ On Hold; Interviewed - Feedback Awaited/ On Hold/ Shortlisted; Semi Interested & Call Back Candidates)",
    "targetStatus": "Interested",
    "body": "Hi [Candidate Name],\nThank you for the interest you showed in the [Job Title] role at Volks Energie. The hiring team has withdrawn this position, so we will not be able to move forward with your application.\nYour details will remain in our confidential Talent Bank, and I will reach out to you if a more suitable opportunity comes up in the future.\nThank you once again for your time and interest, and I wish you every success in your career ahead.\n\nRegards,\n[HR Executive Name]\nHR Executive\nVolks Energie Pvt. Ltd.\nhttps://volksenergie.in/",
    "isSample": true
  }
];

export const SAMPLE_TARGET_COMPANIES: TargetCompanyReference[] = [
  {
    "id": "tc-1",
    "companyName": "Statcon Energiaa Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "Area Sales Manager",
    "headquarters": "NCR, Noida",
    "notes": "204.0"
  },
  {
    "id": "tc-2",
    "companyName": "Ensol Projects Pvt. Ltd",
    "industry": "HVAC",
    "typicalRoles": "Sales",
    "headquarters": "Gujarat",
    "notes": "9.0"
  },
  {
    "id": "tc-3",
    "companyName": "Adhunik Powertech Pvt. Ltd",
    "industry": "HVAC",
    "typicalRoles": "Sales Manager",
    "headquarters": "NCR, Gurgaon",
    "notes": "30.0"
  },
  {
    "id": "tc-4",
    "companyName": "Saft India Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "Sr. Engineer",
    "headquarters": "Bengaluru",
    "notes": "236.0"
  },
  {
    "id": "tc-5",
    "companyName": "Smart Joules Pvt. Ltd",
    "industry": "Both",
    "typicalRoles": "Sales Manager",
    "headquarters": "NCR Delhi",
    "notes": "69.0"
  },
  {
    "id": "tc-6",
    "companyName": "Harcomp Airflex Pvt. ltd",
    "industry": "HVAC",
    "typicalRoles": "Sales Engineer",
    "headquarters": "NCR, Delhi",
    "notes": "151.0"
  },
  {
    "id": "tc-7",
    "companyName": "Bachmann Industries India Ltd",
    "industry": "Solar",
    "typicalRoles": "Dy. General Manager",
    "headquarters": "NCR, Faridabad",
    "notes": "29.0"
  },
  {
    "id": "tc-8",
    "companyName": "MCS India Ltd",
    "industry": "HVAC",
    "typicalRoles": "Sr Project engineer MEP/HVAC",
    "headquarters": "NCR, Gurgaon",
    "notes": "19.0"
  },
  {
    "id": "tc-9",
    "companyName": "Srex Power India Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "Head Business Developement",
    "headquarters": "NCR, Delhi",
    "notes": "95.0"
  },
  {
    "id": "tc-10",
    "companyName": "Anemo Project Pvt. Ltd.",
    "industry": "HVAC",
    "typicalRoles": "Sales And Marketing Specialist",
    "headquarters": "NCR, Gurgaon",
    "notes": "82.0"
  },
  {
    "id": "tc-11",
    "companyName": "Anemo Prime Pvt. Ltd.",
    "industry": "HVAC",
    "typicalRoles": "HVAC design & Sales engineer",
    "headquarters": "NCR, Gurgaon",
    "notes": "111.0"
  },
  {
    "id": "tc-12",
    "companyName": "Ventac AirConditioning",
    "industry": "HVAC",
    "typicalRoles": "Regional Sales Head",
    "headquarters": "NCR, Delhi",
    "notes": "2.0"
  },
  {
    "id": "tc-13",
    "companyName": "S.V. Airtech Pvt. Ltd",
    "industry": "HVAC",
    "typicalRoles": "",
    "headquarters": "NCR, Delhi",
    "notes": "2.0"
  },
  {
    "id": "tc-14",
    "companyName": "TheSmartHVAC (SGL Innovation & Technologies)",
    "industry": "HVAC",
    "typicalRoles": "",
    "headquarters": "NCR, Noida",
    "notes": "5.0"
  },
  {
    "id": "tc-15",
    "companyName": "VS Saurya EnerTech Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "NCR, Gurgaon",
    "notes": "10.0"
  },
  {
    "id": "tc-16",
    "companyName": "Sense Projects Pvt. Ltd",
    "industry": "Both",
    "typicalRoles": "",
    "headquarters": "NCR, Delhi",
    "notes": "12.0"
  },
  {
    "id": "tc-17",
    "companyName": "Su-Vastika Systems Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "NCR, Gurgaon",
    "notes": "25.0"
  },
  {
    "id": "tc-18",
    "companyName": "Dubas Engineering Pvt. Ltd",
    "industry": "Solar Manufacturing",
    "typicalRoles": "",
    "headquarters": "Bengaluru",
    "notes": "18.0"
  },
  {
    "id": "tc-19",
    "companyName": "AS Air Systems Pvt. Ltd",
    "industry": "HVAC",
    "typicalRoles": "",
    "headquarters": "NCR, Delhi",
    "notes": "49.5"
  },
  {
    "id": "tc-20",
    "companyName": "Addwatt Power Solutions Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "NCR, Noida",
    "notes": "128.0"
  },
  {
    "id": "tc-21",
    "companyName": "ARB Buildcon Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Gujarat",
    "notes": "150.0"
  },
  {
    "id": "tc-22",
    "companyName": "Gamut Buildcon Pvt. Ltd",
    "industry": "HVAC",
    "typicalRoles": "",
    "headquarters": "NCR, Delhi",
    "notes": "314.0"
  },
  {
    "id": "tc-23",
    "companyName": "A2Z Infra Engineering Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "NCR, Gurgaon",
    "notes": "336.0"
  },
  {
    "id": "tc-24",
    "companyName": "SolarSquare Energy",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Mumbai",
    "notes": "364.0"
  },
  {
    "id": "tc-25",
    "companyName": "East India Udyog Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "NCR, Ghaziabad",
    "notes": "440.0"
  },
  {
    "id": "tc-26",
    "companyName": "Atlas Constructions Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "NCR, Faridabad",
    "notes": "561.0"
  },
  {
    "id": "tc-27",
    "companyName": "Fuji Electric India",
    "industry": "Both",
    "typicalRoles": "",
    "headquarters": "Chennai",
    "notes": "1210.0"
  },
  {
    "id": "tc-28",
    "companyName": "ACME Solar Holdings Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "NCR, Gurgaon",
    "notes": "1575.0"
  },
  {
    "id": "tc-29",
    "companyName": "Gautam Solar Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "NCR, Delhi",
    "notes": "1580.0"
  },
  {
    "id": "tc-30",
    "companyName": "Vikram Solar Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Kolkata",
    "notes": "2520.0"
  },
  {
    "id": "tc-31",
    "companyName": "Vertiv",
    "industry": "Both",
    "typicalRoles": "",
    "headquarters": "Mumbai",
    "notes": "3680.0"
  },
  {
    "id": "tc-32",
    "companyName": "Exide Industries",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Kolkata",
    "notes": "16707.0"
  },
  {
    "id": "tc-33",
    "companyName": "Chhabi Electricals Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Jalgaon, Maharashtra",
    "notes": ""
  },
  {
    "id": "tc-34",
    "companyName": "Perpetual Power Services Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Bengaluru",
    "notes": "7.0"
  },
  {
    "id": "tc-35",
    "companyName": "Numax Energy Solutions",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Hyderabad",
    "notes": "5.0"
  },
  {
    "id": "tc-36",
    "companyName": "RS Power Systems Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Jaipur",
    "notes": "38.0"
  },
  {
    "id": "tc-37",
    "companyName": "Power-One Micro Systems Pvt.Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Bengaluru",
    "notes": "233.0"
  },
  {
    "id": "tc-38",
    "companyName": "Prostarm Info Systems Ltd (ProstarM)",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Navi Mumbai",
    "notes": "275.0"
  },
  {
    "id": "tc-39",
    "companyName": "M/s Rash Electrical",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Mumbai",
    "notes": "5.0"
  },
  {
    "id": "tc-40",
    "companyName": "DS Systems Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Guwahati",
    "notes": ""
  },
  {
    "id": "tc-41",
    "companyName": "Airtech HVAC Solutions",
    "industry": "HVAC",
    "typicalRoles": "",
    "headquarters": "NCR, Delhi",
    "notes": ""
  },
  {
    "id": "tc-42",
    "companyName": "Icepulse Technologies India Pvt. Ltd",
    "industry": "HVAC",
    "typicalRoles": "",
    "headquarters": "NCR, Ghaziabad",
    "notes": ""
  },
  {
    "id": "tc-43",
    "companyName": "UNIGEN HVAC Pvt. Ltd",
    "industry": "HVAC",
    "typicalRoles": "",
    "headquarters": "Shut Down",
    "notes": ""
  },
  {
    "id": "tc-44",
    "companyName": "Hartek Group",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Mohali, Punjab",
    "notes": "1000.0"
  },
  {
    "id": "tc-45",
    "companyName": "HBL Engineering Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Hyderabad",
    "notes": "1946.0"
  },
  {
    "id": "tc-46",
    "companyName": "Amara Raja Energy & Mobility Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Hyderabad",
    "notes": "11260.0"
  },
  {
    "id": "tc-47",
    "companyName": "Infonpower Systems Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Bengaluru",
    "notes": "24.0"
  },
  {
    "id": "tc-48",
    "companyName": "Live Wire EPC India Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Visakhapatnam",
    "notes": ""
  },
  {
    "id": "tc-49",
    "companyName": "Servilink Engineers Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Vadodara, Gujarat",
    "notes": "50.0"
  },
  {
    "id": "tc-50",
    "companyName": "Mahamai",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "",
    "notes": ""
  },
  {
    "id": "tc-51",
    "companyName": "Zigma tech",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "",
    "notes": ""
  },
  {
    "id": "tc-52",
    "companyName": "Anum Techno Solutions Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Mumbai",
    "notes": "20.0"
  },
  {
    "id": "tc-53",
    "companyName": "Shri Uatpaad Industries Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Varanasi",
    "notes": ""
  },
  {
    "id": "tc-54",
    "companyName": "k1 solutions",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "",
    "notes": ""
  },
  {
    "id": "tc-55",
    "companyName": "Uniline Energy Systems Pvt. Ltd",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "NCR, Delhi",
    "notes": "102.0"
  },
  {
    "id": "tc-56",
    "companyName": "Ultimate Power Solution",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Baddi, Himachal Pradesh",
    "notes": ""
  },
  {
    "id": "tc-57",
    "companyName": "Novergy Energy Solutions Pvt. Ltd.",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Udaipur, Rajasthan",
    "notes": "16.8"
  },
  {
    "id": "tc-58",
    "companyName": "Sunora Solar",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Surat, Gujarat",
    "notes": "200.0"
  },
  {
    "id": "tc-59",
    "companyName": "Pahal Solar",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Surat, Gujarat",
    "notes": "390.0"
  },
  {
    "id": "tc-60",
    "companyName": "Sova Solar",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Kolkata, West Bengal",
    "notes": "522.0"
  },
  {
    "id": "tc-61",
    "companyName": "Oswal Solar",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Karnal, Haryana",
    "notes": "452.0"
  },
  {
    "id": "tc-62",
    "companyName": "Surya International",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "Bhubaneswar, Odisha",
    "notes": "243.0"
  },
  {
    "id": "tc-63",
    "companyName": "Innovational MEP Services Pvt. Ltd",
    "industry": "HVAC",
    "typicalRoles": "",
    "headquarters": "NCR, Delhi",
    "notes": "5.0"
  },
  {
    "id": "tc-64",
    "companyName": "Aerocomposites",
    "industry": "Solar",
    "typicalRoles": "",
    "headquarters": "NCR, Noida",
    "notes": "20.0"
  },
  {
    "id": "tc-65",
    "companyName": "Sharad Airconditioning Company",
    "industry": "HVAC",
    "typicalRoles": "",
    "headquarters": "NCR, Delhi",
    "notes": "21.6"
  }
];

export const SAMPLE_SEARCH_LOGS: SearchLogReference[] = [
  {
    "id": "slog-1",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "HVAC \u2014 Ensol Projects Pvt. Ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Ensol Projects Pvt. Ltd",
    "profilesFound": 4,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-2",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "HVAC \u2014 MCS India Ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "MCS India Ltd",
    "profilesFound": 5,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-3",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "Solar \u2014 Bachmann Industries India Ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Bachmann Industries India Ltd",
    "profilesFound": 8,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-4",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "HVAC \u2014 Adhunik Powertech Pvt. Ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Adhunik Powertech Pvt. Ltd",
    "profilesFound": 18,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-5",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "Both \u2014 Smart Joules Pvt. Ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Smart Joules Pvt. Ltd",
    "profilesFound": 21,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-6",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "HVAC \u2014 Anemo Project Pvt. Ltd.",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Anemo Project Pvt. Ltd.",
    "profilesFound": 3,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-7",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "HVAC \u2014 Anemo Prime Pvt. Ltd.",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Anemo Prime Pvt. Ltd.",
    "profilesFound": 11,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-8",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "Solar \u2014 Srex Power India Pvt. Ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Srex Power India Pvt. Ltd",
    "profilesFound": 14,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-9",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "HVAC \u2014 Harcomp Airflex Pvt. ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Harcomp Airflex Pvt. ltd",
    "profilesFound": 18,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-10",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "Solar \u2014 Saft India Pvt. Ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Saft India Pvt. Ltd",
    "profilesFound": 18,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-11",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "Solar \u2014 Statcon Energiaa Pvt. Ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Statcon Energiaa Pvt. Ltd",
    "profilesFound": 66,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-12",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "HVAC \u2014 Ventac AirConditioning",
    "portal": "LinkedIn / Naukri",
    "booleanString": "Ventac AirConditioning",
    "profilesFound": 6,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-13",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "HVAC \u2014 S.V. Airtech Pvt. Ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "S.V. Airtech Pvt. Ltd",
    "profilesFound": 0,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-14",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "HVAC \u2014 TheSmartHVAC (SGL Innovation & Technologies)",
    "portal": "LinkedIn / Naukri",
    "booleanString": "TheSmartHVAC (SGL Innovation & Technologies)",
    "profilesFound": 1,
    "loggedBy": "Mamta (MK - HR)"
  },
  {
    "id": "slog-15",
    "loggedDate": "",
    "vacancyCode": "VC-004",
    "position": "Solar \u2014 VS Saurya EnerTech Pvt. Ltd",
    "portal": "LinkedIn / Naukri",
    "booleanString": "VS Saurya EnerTech Pvt. Ltd",
    "profilesFound": 0,
    "loggedBy": "Mamta (MK - HR)"
  }
];
