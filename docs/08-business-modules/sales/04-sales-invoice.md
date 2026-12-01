# Sales Invoice Management Specification

**Status:** Bounded invoice lifecycle, Tax/Finance posting, Workflow callback, and payment-term snapshots implemented under ADR-0028, ADR-0038, ADR-0039, and ADR-0043
**Owner:** Sales
**Dependencies:** Sales Order, Delivery, Finance, Tax, Workflow, Document

## 1. Purpose and scope

Sales owns the invoice business document and billing traceability. Finance owns
receivables, accounting, posting, payment, balances, and credit exposure. Tax
owns authoritative tax calculation. Sales must not write Finance or Tax tables.

## 2. Entities and database design

### Header: `sales_invoices`

Candidate fields: UUIDv7 `id`, tenant ID, mandatory branch and financial
year IDs, `invoice_number`, customer ID, sales order ID, delivery ID,
`invoice_date`, currency, `payment_terms`, `due_date`, tax calculation
reference, total snapshots, status, `version_number`, canonical audit metadata,
and approved reversal/cancellation metadata. The current bounded slice does not
add currency or reversal behavior.

### Detail: `sales_invoice_items`

Candidate fields: UUIDv7 `id`, tenant ID, mandatory branch and financial
year references, `invoice_id`, source order or delivery item reference, line
number, description snapshot, quantity, unit, unit price, discount snapshot,
tax snapshot, line totals, and canonical audit columns.

The initial slice uses numeric(18,4) quantities and prices, numeric(18,4) line
totals, and immutable finalized snapshots. Invoice issuance snapshots the authoritative Tax result and creates an
idempotent Finance posting. It also snapshots the UTC issue date, canonical
`Net N` terms, and due date (`issue date + N days`) in the same issuance
transaction. Customer `creditDays` is read through the Customer application
contract; null defaults to 30 and values must be integers from 0 through 365.
Draft invoices have no payment-term snapshot; issued snapshots are immutable.
Migration 0026 adds nullable invoice snapshot columns without fabricating terms
for historical invoices. Its `NOT VALID` constraints preserve existing rows
while enforcing the invariant for new or updated records. Recovery is an
application rollback with the additive schema retained; RLS and tenant ownership
are unchanged. Mandatory branch and financial-year references follow ADR-0025.

## 3. Lifecycle and authorization

The initial lifecycle is `DRAFT -> ISSUED` or `DRAFT -> CANCELLED`. Issued
records are immutable. Finance posting is active through the bounded
Finance contract; payment state and reversal remain outside this slice.

No ordinary PATCH is allowed after issue/finalization. Candidate permissions
requiring approval: `sales.invoice.read`, `create`, `update`, `review`,
`approve`, `issue`, `cancel`, `reverse`, and `close`.

## 4. API, frontend, security, and tests

Base path: `/api/v1/sales/invoices`; create/list/detail/draft-update and
explicit lifecycle operations are required. Exact schemas, response totals,
error mapping, numbering, idempotency, and cross-module status projection are
bounded by ADR-0028. Creation is idempotent by delivery and idempotency key;
numbering is server-generated through `code_counters`.

Flutter requires list/create/detail/edit-draft screens, lifecycle actions,
server-rendered totals/status, loading/empty/error/pagination/filter states,
routing, module enablement, and permissions.

Use tenant-local transactions, RLS/FORCE RLS, immutable issued records,
version conflicts, audit, rollback, and restricted-role PostgreSQL tests.
HTTP tests must cover cross-tenant and unauthorized-Branch GET/LIST/PATCH/DELETE
and finalized-document mutation rejection.

## 5. Integration boundary

Tax calculation requests use the Tax contract. Finance posting uses the Finance
contract. Approval and review use
Workflow. Issuance requests Finance posting through the Finance contract. Sales reads
Customer credit days through the published Customer application contract, which
requires the CRM module and `customer.read` permission in the issuing context.
The current Finance contract provides posting only; credit-exposure enforcement
remains blocked until Finance publishes an authoritative balance/settlement
contract.
Documents use Document Management. Sales stores provider references and
authoritative snapshots, not provider-private records.

## IMPLEMENTATION STATUS

**IMPLEMENTED — BOUNDED OPERATIONAL SLICE** — ADR-0028 provides delivery
conversion, immutable line snapshots, lifecycle, numbering, idempotency,
authorization, audit/versioning, RLS/FORCE RLS, Tax snapshots, Finance posting,
and invoice-date/payment-term/due-date snapshots. The bounded Workflow callback
is implemented under ADR-0043. Credit-limit enforcement remains blocked because
the current Finance contract does not expose authoritative receivable exposure
or payment settlement. Document integration remains a provider-neutral
boundary.
