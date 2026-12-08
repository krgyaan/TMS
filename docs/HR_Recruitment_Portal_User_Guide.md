# HRMS Recruitment Portal — HR User Guide

Welcome to the **Volks Energie HRMS Recruitment Portal**. This guide walks you through everything you need to manage open job requisitions, track candidates from first call to joining, schedule interviews, manage employee referrals, and send ready-to-use WhatsApp messages — all from one place.

---

## 1. Portal Overview

The Recruitment Portal replaces manual spreadsheets with a structured, end-to-end hiring workspace organized into **8 tabs**:

| Tab | What It Is Used For |
| --- | --- |
| **Vacancies** | Create and track all job openings (`Active`, `On Hold`, or `Filled`), seat counts, JD status, and hiring progress. |
| **Candidates** | Manage every applicant across the 8-step hiring pipeline (Profile → Screening → Call Logs → HR Interview → Technical Interview → Director Interview → Offer → Joining/Closure). |
| **Today's Calls** | View all callbacks and follow-up calls scheduled for today so no candidate is missed. |
| **Interviews** | See all upcoming and completed HR, Technical, and Director interviews across every open role. |
| **Referrals** | Track Employee Referral candidates, joining dates, 90-day payout eligibility dates, and payout statuses. |
| **WhatsApp Templates** | Copy or launch pre-written WhatsApp messages (Introduction, Call Back, Not Reachable, Interview Call Letter, Offer, Closure) with candidate details filled in automatically. |
| **Reference** | Quick reference directory for Target Companies, Portal Search Logs, and Nearby Office Locations (Mohan Estate / Delhi NCR). |
| **Filled Archive** | View historical filled vacancies and closed/joined candidates for audit and reporting. |

`[Screenshot: Recruitment Portal main dashboard showing the 8 navigation tabs and top action bar]`

---

## 2. Getting Started

### How to Open the Portal
1. Log in to **TMS** with your company account.
2. In the left sidebar, expand **HRMS**.
3. Click **Recruitment** (or open `/hrms/recruitment` directly).

`[Screenshot: Left sidebar with HRMS expanded and Recruitment highlighted]`

### Understanding Your Access Role
The portal supports four role views so every stakeholder sees only what they need:
- **HR (Full Access):** Create/edit vacancies, add candidates, log calls, schedule interviews, release offers, mark joining, and manage referrals.
- **Team Leader:** Review candidates assigned to them and submit Technical Interview feedback.
- **Director:** Review candidates who have cleared Technical rounds and record final selection decisions.
- **Leadership (View Only):** View vacancy summaries, seat counts, and overall hiring progress without editing records.

### Top Bar Controls
- **Export CSV:** Downloads the currently filtered rows of your active tab as a spreadsheet-ready `.csv` file.
- **Primary Action Button (`+ New Vacancy` / `+ Add Candidate`):** Opens the slide-over form for the active tab.

---

## 3. Step-by-Step Workflows

### A. Creating and Managing a Vacancy
1. Open the **Vacancies** tab and click **+ New Vacancy**.
2. Fill in the required fields: **Position Title**, **Function**, **Start Date**, **Number of Vacancies**, **Reporting To**, and **JD Status**.
3. Optionally enter **Location**, **Salary Range**, **Assigned HR**, and **Initial Remarks**.
4. Click **Save Vacancy**. The portal automatically assigns a unique Vacancy Code (e.g., `VC-014`).
5. To open a vacancy's full details, click its row in the table. From the Vacancy Detail page you can:
   - View **Vacancy Details** (Function, Location, Reporting To, Salary Range, Seats Filled/Open, JD Status).
   - Click any **Candidate Stage card** to jump straight to that vacancy's candidates filtered by stage.
   - Change **Vacancy Status** (`Active`, `On Hold`, or `Filled`) with a reason and effective date.
   - Add timestamped **Chronology Notes** (automatically formatted as `DD.MM.YY: Initials: Note`).
   - Delete an obsolete vacancy from the row menu (with confirmation prompt).

> **Important Rule:** Only **Active** vacancies whose **JD Status** is set to **Finalized** appear in the role dropdown when adding a new candidate.

`[Screenshot: New Vacancy slide-over form and Vacancy Detail page]`

---

### B. Adding a New Candidate
1. Open the **Candidates** tab and click **+ Add Candidate**.
2. Select the **Applied Role** (shows eligible Active vacancies with a Finalized JD).
3. Choose the **Source** (e.g., `Naukri Resdex`, `LinkedIn`, `Employee Referral`, `Direct Contact`).
   - If you choose **Employee Referral**, enter the **Referrer Name** — the portal automatically creates a tracking entry in the **Referrals** tab.
4. Optionally upload a CV file to pre-fill available details, then enter/verify **Candidate Name**, **Contact Number**, **Email**, **Current Employer**, **Designation**, **Experience**, **Current/Preferred Location**, and **Education**.
5. Click **Save Candidate**.
   - The portal automatically checks for duplicate **Email** or **Contact Number** before saving and alerts you if the candidate already exists.

`[Screenshot: Add Candidate drawer with duplicate check warning]`

---

### C. Moving a Candidate Through the 8-Step Pipeline
Click any candidate row to open the **Candidate Detail Page** and work through each stage in order:

1. **Step 1 — Profile:** View or edit basic candidate details and upload/update CV filename.
2. **Step 2 — Screening (Pruning):** Rate **Primary Relevance (1–5)** and **Secondary Relevance (1–5)**. The portal automatically calculates the **Overall Score** to 1 decimal place. Select **Pruning Cleared** or **Pruning Rejected**.
3. **Step 3 — Call Log:** Record every outreach attempt with outcome (`Interested`, `Semi Interested`, `Call Back`, `Not Reachable`, `Perpetually Not Reachable`, or `Not Interested`), notice period, salary expectations, and remarks.
   - If you select **Call Back**, enter the **Call Back Date & Time** — the candidate automatically appears in the **Today's Calls** tab on that date.
4. **Step 4 — HR Interview:** Unlocked once the candidate is marked **Interested**. Enter date, time, mode (`Offline`, `Online`, `Telephonic`), ratings, and HR Recommendation (`Shortlist for Technical Interview`, `Hold`, or `Reject`).
5. **Step 5 — Technical Interview (Team Leader):** Unlocked once HR shortlists the candidate. Assign the Team Leader, schedule the slot, and record technical evaluation ratings and decision (`Selected for Director Interview`, `Hold`, or `Reject`).
6. **Step 6 — Director Interview:** Unlocked once cleared by the Team Leader. Record final Director decision (`Selected`, `Hold`, or `Reject`).
7. **Step 7 — Offer:** Unlocked once **Selected** by the Director. Enter **Offered Salary**, **Offer Date**, **Expected Joining Date**, and track **Offer Response** (`Pending`, `Accepted`, `Declined`).
8. **Step 8 — Joining & Onboarding Handoff:** Once the candidate joins, mark **Joining Status = Joined** and enter the **Actual Joining Date**.
   - **Automatic Onboarding Handoff:** Marking a candidate as **Joined** automatically sends their details to the **HRMS Onboarding Dashboard** (`/hrms/onboarding/dashboard`) as a new hire request, updates the vacancy's filled seat count, and calculates the **90-day Referral Payout Due Date** if they came via Employee Referral.

`[Screenshot: Candidate Detail Page showing the 8-step progress bar and stage action drawer]`

---

### D. Using Today's Calls & Interviews Tabs
- **Today's Calls:** Filter or search scheduled callbacks for today. Click a row to log the follow-up outcome or reschedule the callback with a reason.
- **Interviews:** View all scheduled, completed, rescheduled, or no-show interviews across HR, Technical, and Director rounds. Click any row to open the interview feedback form directly.

---

### E. Sending WhatsApp Messages
1. Open the **WhatsApp Templates** tab (or click **Send WhatsApp** inside a Candidate's detail view).
2. Choose the template matching the candidate's current stage (e.g., *Introduction Message*, *Call Back*, *Not Reachable*, *CV Shortlisted*).
3. Candidate placeholders (`[Candidate Name]`, `[Job Title]`, `{{candidateName}}`, `{{role}}`, `{{interviewTime}}`, `{{company}}`) are replaced automatically.
4. Click **Copy** or **Open in WhatsApp** (`wa.me` link). Sent messages are recorded in the candidate's activity timeline.

`[Screenshot: WhatsApp Templates tab with preview toggle and one-click copy/send buttons]`

---

### F. Tracking Employee Referrals
1. Open the **Referrals** tab to see all Employee Referral candidates.
2. When a referred candidate is marked **Joined**, the **Payment Due Date** is automatically set to **Joining Date + 90 days**.
3. Click a referral row to update **Referral Amount**, **Payment Status** (`Pending`, `Approved`, `Paid`), **Payment Date**, and **Remarks**.

---

### G. Searching, Filtering, and Exporting
- Use the **Search box** at the top of any tab to filter instantly by code, name, role, phone, email, or employer.
- Use status/function/stage filter pills to narrow large lists.
- Click **Export CSV** in the header to download the currently visible table rows.

---

## 4. Field Reference

### Vacancy Form Fields
| Field | Required? | Expected Format / Notes |
| --- | --- | --- |
| **Position Title** | Yes | Must be unique among open (`Active` / `On Hold`) vacancies. |
| **Function** | Yes | e.g., `Admin.`, `HVAC`, `DC`, `F&A`, or add a custom function. |
| **Start Date** | Yes | Calendar date (`YYYY-MM-DD`, displayed as `DD-MM-YYYY`). |
| **Total Vacancies** | Yes | Whole number `1` or greater. |
| **Reporting To** | Yes | Hiring manager / Team Leader name. |
| **JD Status** | Yes | `Not Started`, `In Progress`, or `Finalized` (must be `Finalized` to add candidates). |
| **Salary Min / Max** | Optional | Numeric amount with period (`Per Month` or `Per Annum`). Leave blank if undecided. |
| **Location** | Optional | Office or site location (e.g., `Mohan Estate`, `Delhi NCR`). |
| **Assigned HR** | Optional | HR executive responsible for the requisition. |

### Candidate Form Fields
| Field | Required? | Expected Format / Notes |
| --- | --- | --- |
| **Applied Role** | Yes | Selected from eligible Active vacancies with Finalized JD. |
| **Candidate Name** | Yes | Full name of the applicant. |
| **Contact Number** | Yes | 10-digit mobile number (checked for duplicates). |
| **Email** | Optional / Recommended | Valid email address (checked for duplicates). |
| **Source** | Yes | `Naukri Resdex`, `LinkedIn`, `Employee Referral`, `Website`, `Direct Contact`, `Walk-in`, or `Consultant`. |
| **Referrer** | Conditional | Required when **Source** is `Employee Referral`. |
| **Experience** | Optional | Years of experience as a number (e.g., `2.5`). |
| **Annual Salary** | Optional | Numeric annual CTC in INR (e.g., `360000`). |
| **Current / Preferred Location** | Optional | City or locality name. |

---

## 5. Status & Score Cheat Sheet

| Metric / Field | How It Works |
| --- | --- |
| **Daily Action Bar** | Shows live counts for **Active Vacancies**, **Active Candidates**, **Today's Calls**, **Upcoming Interviews**, and **Pending Joinings**. Click any card to jump directly to that view. |
| **Relevance Score (Screening)** | Automatically averaged from **Primary Relevance (1–5)** and **Secondary Relevance (1–5)** to 1 decimal place (e.g., `4` and `5` → `4.5`). |
| **Consolidated Status** | Automatically derived from the candidate's latest completed stage (`Pruning Cleared` → `Interested` / `Call Back` → `Shortlisted` → `Selected for Director Interview` → `Selected` → `Offer Released` → `Joined` / `Closed`). |
| **Interview Overall Ratings** | Auto-calculated from each round's rating criteria (HR: Relevance + Interest + Communication; Technical/TL: Relevance + Interest + Performance; Director: Relevance + Interest + Performance + Potential + Cultural Fit). |
| **Referrer's Incentive Due On** | Automatically computed as **Actual Joining Date + 90 days** only when Source is `Employee Referral` and Joining Status is `Joined`. Otherwise displays `—`. |

---

## 6. Quick Tips & Troubleshooting

| Message or Situation | What It Means | How to Fix It |
| --- | --- | --- |
| **"Position title already exists among open vacancies"** | Another `Active` or `On Hold` vacancy already uses the same title. | Edit the existing vacancy to add more seats, or mark the old vacancy `Filled` before opening a new one. |
| **Role does not appear in the "Add Candidate" dropdown** | The vacancy is either `On Hold`/`Filled`, or its **JD Status** is not `Finalized`. | Open the vacancy, set **Status** to `Active`, and change **JD Status** to `Finalized`. |
| **Duplicate candidate alert appears** | A candidate with the same **Email** or **Contact Number** is already in the portal. | Open the existing candidate profile instead of creating a duplicate entry. |
| **Interview / Offer / Joining step is locked** | The prerequisite step has not been passed yet (for example, Technical Interview requires HR to shortlist the candidate first). | Complete and save the previous stage with a positive decision to unlock the next step. |
| **Referral Payment Due Date is blank** | The 90-day due date is calculated **only** when Source is `Employee Referral` and Joining Status is `Joined` with an Actual Joining Date. | Confirm the candidate's Joining Status is set to `Joined` and the Actual Joining Date is filled in. |
| **A joined candidate is not yet in Onboarding** | Ensure the candidate has a valid email address when marking them `Joined`. | Check `/hrms/onboarding/dashboard` — if the email was missing at joining time, add it and re-save or create the request from Onboarding. |
| **Changes don't appear immediately** | Check for any red validation message or network toast in the top-right corner. | Fix the highlighted field and click Save again; tables refresh automatically once saved. |
