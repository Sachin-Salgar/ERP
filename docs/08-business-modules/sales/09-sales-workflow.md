# Sales Approval and Workflow Integration Specification

**Status:** IMPLEMENTED — BOUNDED CANONICAL WORKFLOW/BPM INTEGRATION FOR SALES DOCUMENT PROFILES
**Owner:** Workflow platform; Sales remains domain owner

## 1. Purpose and scope

Sales requests workflow approvals for documents or transitions. Workflow owns
definitions, rules, tasks, assignments, approvals, delegation, escalation,
and workflow history. Sales owns the Sales document and applies an authorized
decision.

## 2. Required contract

The canonical platform Workflow/BPM contract provides the implemented bounded integration. Sales Return uses:

- document type `sales_return` and action `APPROVE`;
- tenant, Branch, document ID, and document version context;
- idempotent workflow start through the canonical operation key;
- pending task state and canonical approval decision;
- module callback/application-service handling of APPROVED or REJECTED decisions.

The shared workflow engine owns workflow definitions, tasks, assignments, approval decisions, and workflow audit. Sales remains authoritative for the Sales Return record and applies the resulting decision through its application service.

The current bounded implementation uses a synchronous application callback after the canonical workflow decision is committed. Fully atomic cross-component state changes, asynchronous retries/compensation, delegation, escalation, and richer rule evaluation remain governed future extensions under ADR-0043.

## 3. Sales persistence and security

Sales may store workflow instance/task references and current projection
metadata, but not duplicate Workflow private records. Any Sales projection
requires tenant ID, mandatory branch and financial-year references where
transactional, `version_number`, canonical audit metadata, and RLS/FORCE RLS.

Sales must verify Tenant, Branch where applicable, document ID, document `version_number`, and
permission before applying a decision. Client-provided approval state is never
authoritative.

## 4. API/frontend/tests

Sales lifecycle endpoints remain explicit. Workflow actions are not exposed
through arbitrary PATCH. Candidate permissions must use the established resource/action form, such as
`sales.<resource>.approve` and `sales.<resource>.reject`; exact resource/action
keys require approval and are not registered by this specification.

Flutter displays server-authoritative approval/task state and only authorized
actions. Tests cover stale decisions, replayed callbacks, cross-tenant
callbacks, RLS, rollback, audit, and provider failure.

Sales Return approval is now connected to the canonical Workflow/BPM engine. Sales owns the `REQUESTED`, `INSPECTED`, `APPROVED`, `REJECTED`, `PROCESSED`, `CLOSED`, and `CANCELLED` business states and their invariants; Workflow owns the configurable approval orchestration and decision task. The Sales Return application service applies APPROVED/REJECTED outcomes through an explicit callback. Direct module-local approve/reject endpoints and permissions are removed.

## IMPLEMENTATION STATUS

**IMPLEMENTED — BOUNDED SALES WORKFLOW INTEGRATION**. Sales Quotation, Order,
Invoice, Return, and Credit Note submission routes use canonical Workflow/BPM
callbacks. The integration is limited to the currently implemented
Workflow/BPM foundation described by ADR-0043; richer rule evaluation,
delegation execution, and escalation remain future verticals.

Terminal decision callbacks are replay-safe across all five Sales profiles:
when the Sales record already reflects the same approved or rejected outcome,
the callback returns the current record without repeating its lifecycle
transition. Focused service tests cover approved and rejected decision replays.

## Approved Sales commercial and approval rules

1. **Quotation approval**
   - `DRAFT -> SENT` is workflow-gated when an active `SALES_QUOTATION`
     workflow exists for the transaction branch.
   - Standard approval triggers are an effective discount above 10% or a gross
     document amount above the branch-configured quotation threshold.
   - No active workflow means sending completes directly.

2. **Discount stacking**
   - ADR-0032 remains authoritative: discount rules do not stack.
   - The highest applicable published effective-dated percentage rule is used.
   - Standard Sales discounts are capped at 50%. Discounts above 10% require
     workflow approval or an explicitly authorized override.

3. **Tax rounding**
   - Tax is calculated by the Tax service after discount resolution.
   - Intermediate values use `numeric(18,4)` and final tax amounts round to two
     decimal places using ROUND_HALF_UP.
   - Invoice and credit-note tax snapshots are immutable after issuance.

4. **Credit limits**
   - Customer `outstandingLimit` is the tenant-scoped credit limit.
   - `null` means no configured limit; a numeric limit, including zero, is
     intended to be enforced against authoritative current Finance exposure.
   - Enforcement is **BLOCKED**: ADR-0039 provides idempotent posting only and
     does not expose receivable balances, receipts, or settlements. Sales must
     not estimate exposure from its invoices or query Finance-owned tables.
   - Issuance must reject an over-limit customer unless an authorized override
     is implemented through a registered `sales.credit_limit.override`
     permission. Neither exposure enforcement nor the override is currently
     implemented.
5. **Payment terms**
   - The default is Net 30.
   - Customer `creditDays`, from 0 through 365, overrides the default.
   - The issue date is the UTC calendar date when invoice issuance succeeds.
   - The immutable invoice snapshot is `Net N`, where N is the effective
     numeric credit-day value; due date is the issue date plus N calendar days.
     Null customer credit days use 30. Draft invoices have no date/terms
     snapshot, and the snapshot is written only during issuance.
   - Customer free-text `paymentTerms` is not used to calculate the due date;
     the numeric `creditDays` value is authoritative for this bounded rule.

6. **Invoice workflow**
   - Lifecycle is `DRAFT -> ISSUED -> CANCELLED`.
   - Active `SALES_INVOICE` workflow gates issuance; otherwise issuance proceeds
     after Tax and Finance preconditions pass.
   - Issued invoices are immutable.

7. **Return and credit workflow**
   - Sales Return uses canonical approval for
     `INSPECTED -> APPROVED/REJECTED` and correction.
   - Processing requires approved status and idempotent Inventory return.
   - A processed return produces at most one credit note. Issued credit notes
     are immutable and cannot exceed the accepted return amount.
