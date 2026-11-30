# HR Module Implementation Status

**Current status: PARTIAL.** Bounded HR database, backend service/API, and
Flutter workspace implementations exist in the modular monolith, but the
architecture-wide HR target is not verified as complete.

Current evidence includes migrations `0015_hr_module.sql` through
`0020_hr_identity_access_invariants.sql`, `HrService`, tenant-authenticated HR
routes, a Flutter HR workspace, five focused HR service-security unit tests,
and one PostgreSQL integration proof. The integration proof exercises employee
creation, cross-tenant read denial, attendance check-in/check-out, payroll
calculation, and payslip retrieval. This evidence does not establish completion
or end-to-end acceptance of every architecture-listed HR capability.

The code contains persistence and API surfaces for organization, employee
lifecycle, attendance, leave, payroll, recruitment, performance, training,
compliance, employee self-service, and workforce reporting. Implemented behavior
and validation depth vary by capability; the broader architecture remains a
target, not a completion claim.

**Workflow governance blocker:** current HR source exposes submission and
decision handling for `HR_*` workflow document types. Approved ADR-0043
authorizes only the bounded Procurement Purchase Order integration and
explicitly does not authorize HR workflow integrations. Do not describe the HR
workflow code as architecture-compliant or extend it until a new approved
decision resolves this boundary. The HR module architecture's broader workflow
requirements do not override ADR-0043.

Payroll calculation is deterministic from configured salary, attendance, adjustment, loan and reimbursement inputs. Statutory behavior remains configuration-driven; no universal tax, PF, ESI, professional-tax, banking or payment-provider assumptions are embedded.

Financial posting remains an integration boundary: HR owns payroll calculation and payroll records, while Finance owns accounting persistence and posting semantics.

The frontend exposes HR employee, organization, attendance, leave, payroll,
recruitment, performance, training, compliance, ESS and reporting workspaces.
These are UI entry points, not proof of complete workflows. Backend
authorization remains the security boundary.


## ERP Access and Identity Boundary (Current Implementation)

HR employee records and ERP access are intentionally separate concerns.

An Employee may exist without an ERP login. When authorized access is granted, HR uses the canonical platform identity/access boundary:

Employee
→ Identity
→ Tenant Membership
→ ERP User
→ Roles / Branch Access / Permissions

Employee creation does not automatically create an ERP user.

The HR access lifecycle is exposed through tenant administration and HR-aware access history. Supported operations include provisioning access, suspension, revocation, restoration, branch access assignment/revocation, and invitation/password lifecycle through the existing account-security mechanism.

ERP users who are not HR employees remain valid platform users. Tenant administration is the canonical non-HR entry point for such users; HR must not become a universal user-provisioning system.

## Current HR Code-to-Implementation Map

| HR capability | Existing code surface (verification depth varies) | Primary implementation |
|---|---|---|
| Employee Master | Employee CRUD/lifecycle, employment history, skills, documents | hr-service + HR repositories/routes |
| Organization | Business units, divisions, departments, sections, teams, positions | hr-service + organization persistence |
| ERP Access | Explicit employee-to-identity/user linking and lifecycle | identity-provisioning-service + tenant-administration routes |
| Recruitment | Requisitions, openings, candidates/applications, interviews, offers, accepted-offer onboarding | hr-service |
| Attendance | Punches, evaluation, correction, import, finalization, shifts/holidays | hr-service |
| Leave | Types, policies, balances, requests, approval/cancellation, calendar/policy processing | hr-service |
| Payroll | Salary structures, periods/runs, calculation, validation, close, reversal, payslips, adjustments, loans/reimbursements | hr-service |
| Statutory | Versioned configuration and configuration-driven calculation | hr-service + HR migrations |
| ESS | Current employee-scoped ESS operations and approved requests | hr-service + HR routes |
| Performance | Performance cycles/goals/assessments | hr-service |
| Learning/Training | Training and learning records/certification | hr-service |
| Compliance/Employee Relations | Compliance tasks and ER records | hr-service |
| Reporting | Workforce/HR summary reporting | hr-service/reporting routes |
| Workflow | HR workflow submission/decision code exists, but is outside ADR-0043's approved integration scope and is blocked pending a new approved decision | workflow-service + HR integration |

### Evidence requirements

A capability is considered fully documented only when its owning specification explains its business purpose, lifecycle, validation/invariants, authorization, persistence ownership, API/application contract, workflow behavior where applicable, audit/transaction semantics, frontend entry point, tests, and known limitations.

Architecture-only or future HR capabilities must be labelled as such and must not be described as available functionality.
