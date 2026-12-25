# Employee Payroll Design (Proposal)

Status: design only. This document does not change the production application, Firestore schema, or security rules.

## 1. Existing facts verified on main

- Employee profiles live in `employees/{uid}`; the profile includes `uid`, `name`, `email`, `roleType`, `status`, `departmentIds`, `repairTypeIds`, and invitation metadata.
- Work submissions are stored in three collections:
  - `repairWorkOrders`: employee UID, department ID 1, repair type (101 spray / 102 hand), work date, order/style/color, quantity, note, submitted status, createdAt.
  - `cleanWorkOrders`: employee UID, department ID 2, work date, order/style/color, quantity, note, submitted status, createdAt.
  - `weaveWorkOrders`: employee UID, department ID 3, same generic work-order shape.
- Work orders are employee-submitted and immutable under current Firestore rules. Employees can read only their own department records; admins can read all.
- `appSettings/departmentWages` stores department daily rates with effective dates.
- `dailyRecords/{date}_dept_{departmentId}` is an admin-only daily department accounting snapshot. It calculates department labor as headcount × dailyWagePerPerson. It is not an employee payroll ledger.
- There is currently no verified individual attendance or monthly payroll collection in the main-branch schema.

## 2. Recommended separation of concerns

Do not derive a worker's payable wage directly from department profit records. Keep these concepts separate:

1. **Attendance** — one employee/day record, including attendance status and approved overtime.
2. **Production** — the existing work-order collections remain the source of submitted quantities.
3. **Pay rules** — versioned rules with effective dates, scoped to an employee or department.
4. **Payroll statement** — a monthly immutable snapshot of calculated amounts, with a correction/adjustment trail.

## 3. Proposed data model (not implemented)

### `attendanceRecords/{yyyy-mm-dd}_{uid}`
Suggested fields:
- `employeeUid`, `departmentId`, `workDate`
- `attendanceStatus`: present / leave / absent / holiday
- `regularUnits` or `regularHours` only if the business actually tracks them
- `overtimeMinutes` and `overtimeApprovedBy` only when overtime is approved
- `createdBy`, `createdAt`, `updatedAt`

### `employeePayRules/{ruleId}`
Suggested fields:
- `employeeUid` (optional when the rule is department-wide)
- `departmentId`, `payMode` (daily / piece_rate / hybrid)
- `dailyRate`, `pieceRates` (only fields relevant to the selected mode)
- `effectiveFrom`, `effectiveTo`, `status`, `createdBy`, `createdAt`

Rules must be immutable after they have been used for a finalized payroll period; create a new effective-dated rule instead.

### `payrollPeriods/{yyyy-mm}`
Suggested fields:
- `period`, `status` (draft / finalized / reopened)
- `createdBy`, `createdAt`, `finalizedBy`, `finalizedAt`

### `payrollStatements/{yyyy-mm}_{uid}`
Suggested fields:
- `period`, `employeeUid`, `departmentId`
- `attendanceDays`, `leaveDays`, `absentDays`
- `productionSummary` (source collection/type and accepted quantity)
- `basePay`, `piecePay`, `bonus`, `allowance`, `deduction`, `netPay`
- `currency: "VND"`
- `ruleSnapshot`, `calculationVersion`
- `status`, `finalizedBy`, `finalizedAt`

The finalized statement must retain a snapshot of the rates and calculation inputs used at the time. Do not recalculate a finalized period from subsequently edited settings.

## 4. Calculation safeguards

- A submitted work order is not automatically an accepted payable quantity if the business needs supervisor approval or rework exclusion. Confirm the actual rule before implementing piece-rate pay.
- Never count a rework batch twice. If rework is tracked, distinguish original production, rework, and accepted output explicitly rather than inferring from free-text notes.
- Daily department accounting and employee payroll must not both be added together as labor expense in profit reports. One is an operational estimate/snapshot; the other is the employee-level payable ledger. Define one authoritative cost source before linking them.
- Validate all monetary inputs as finite, non-negative VND integer amounts where applicable; compute totals on trusted code and validate them in Firestore rules or a trusted backend.
- Use deterministic period/employee document IDs and transactions to prevent duplicate payroll statements.

## 5. Security requirements

- Employees may read only their own attendance and payroll statements.
- Employees must not create or edit finalized statements, pay rules, or other employees' attendance.
- Only active admins may manage pay rules, finalize periods, and read department-wide payroll.
- Do not expose pay settings or finance summaries to employee clients.
- Security rules must enforce the above; hiding UI elements is not a security boundary.

## 6. Decisions required before implementation

1. Pay mode: fixed daily wage, piece rate, or hybrid (both supported per employee).
2. Attendance source: manager records daily attendance, or import/use another trusted attendance source.
3. Piece-rate eligibility: submitted quantity, supervisor-accepted quantity, or accepted quantity excluding rework.
4. Overtime, bonuses, allowances, deductions, and leave-pay rules.
5. Who can finalize a month and whether a finalized month can be reopened.

No payroll calculation code or Firestore rules should be changed until these rules are confirmed and tested against representative examples.


## 7. Additional UI verification on main

The existing main-branch UI already contains:
- A **工资管理** navigation item and a `module-salary` page.
- A `wageRateForm` for department, effective date, and per-person daily VND rate.
- A `wageRateHistory` list loaded from `appSettings/departmentWages`.
- The effective department rate is copied into the daily department accounting form for the selected work date.
- An admin employee directory that loads `employees` and displays each employee's name/email, department access, and active/disabled state.

This confirms the existing wage screen is a department-rate configuration screen, not an individual salary statement screen. The employee directory is reusable as the source of employee identities, but it does not itself contain attendance or individual pay history.

## 8. Safe implementation sequence

1. Add a read-only admin preview that aggregates existing submitted work orders by employee, date, and department. Label all quantities as **submitted**, not approved or payable.
2. Add an attendance workflow only after deciding who records attendance and which statuses affect pay.
3. Add employee/department pay rules after the pay mode and piece-rate eligibility are confirmed.
4. Add draft payroll calculation and side-by-side test examples before enabling finalization.
5. Add employee self-service statements only after Firestore rules have been emulator-tested for cross-employee denial and admin access.

The read-only production preview must not write payroll documents, change work orders, or feed department profit calculations.
