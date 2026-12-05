# Workflow & BPM Module Architecture

## 1. Purpose

Workflow and Business Process Management (BPM) provides reusable orchestration capabilities used by ERP business modules. It centralizes configurable process definitions, human tasks, approvals, business rules, SLA handling, event-driven automation, process monitoring, and related automation capabilities.

The workflow engine is a **platform capability**, not a second implementation owned independently by each business module.

## 2. Canonical Ownership

- Workflow engine/platform architecture: `docs/09-platform-services/01-platform-service-architecture.md`
- Business-module workflow usage and domain-specific definitions: this document
- Module contracts and integration rules: `docs/04-backend/21-module-development-guidelines.md`
- Central security architecture: `docs/06-security/04-enterprise-security-architecture.md`

Business modules remain authoritative for their own business data. Workflow coordinates actions against those modules; it does not take ownership of their domain records.

## 3. Architectural Position

Workflow/BPM is a reusable platform capability within the modular-monolith architecture. It is not an independently deployed business microservice by default.

Business modules invoke workflow capabilities through established application contracts. Cross-module communication may use synchronous application calls, asynchronous processing, or events where appropriate. Event-driven processing is not mandatory for every operation.

The deleted Project Management module is **not** an active integration dependency.

## 4. Workflow Definitions and Process Modeling

A workflow definition describes a business process independently from module application code.

A definition may contain:

- Identifier and name
- Business domain
- Trigger
- Version
- Status
- Effective period
- Owner
- Conditions and rules
- Tasks and transitions
- SLA requirements
- Exception paths

Supported process concepts may include start/end events, human tasks, service tasks, decisions, parallel activities, timers, event handlers, and exception paths.

Workflow definitions are versioned. Published definitions must not silently change the meaning of already-running instances. Running instances remain associated with the version from which they were started.

Publication validation should detect structural problems such as missing transitions, unreachable activities, invalid participants, invalid rule configuration, and other supported consistency errors.

## 5. Human Task Management

Workflow tasks represent actionable human work such as approvals, reviews, inspections, verification, data collection, or manual activities.

Tasks may contain:

- Workflow instance reference
- Assigned user, role, queue, or other supported assignment target
- Priority
- Due date
- SLA
- Status
- Completion information
- Comments and collaboration history
- Linked business/document records

Assignment may be direct, role-based, queue-based, round-robin, skill-based, or otherwise configured where supported.

Task and collaboration history must remain auditable and must not be used to bypass authorization.

## 6. Approval Management

Approval management provides configurable routing for transactions, documents, and other business activities that require authorization.

Approval rules may consider organization, business unit, department, cost center, transaction value, risk, document type, role, and configured approval matrices.

Supported actions may include:

- Approve
- Reject
- Return for revision
- Request information
- Delegate
- Escalate
- Cancel

Delegation and escalation must remain auditable. Approval audit records must capture the decision, actor, time, relevant status transition, comments, delegation, and escalation history as applicable.

Approval logic belongs in the workflow/policy capability rather than being independently reimplemented by every business module.

## 7. Business Rules

The Business Rules capability externalizes configurable policy from application code where appropriate.

Rule categories may include:

- Validation
- Calculation
- Approval
- Pricing
- Eligibility
- Routing
- Compliance
- Notification
- Assignment

Rules are versioned and may have conditions, actions, priorities, effective dates, and lifecycle status.

A supported lifecycle may include draft, validation, testing, approval, publication, execution, monitoring, and retirement.

Rule conflicts must be detected or resolved according to explicitly defined priorities, groups, exclusions, and execution order. Rules must not silently override authoritative domain invariants implemented by a business module.

## 8. Event-Driven Automation

Business events can initiate workflow processing, notifications, integrations, calculations, approvals, or other configured actions.

Supported event concepts may include:

- Domain events
- Integration events
- Workflow events
- Notification events
- Audit/security events
- System events
- Scheduled events

Where an event-processing infrastructure is used, it should provide the applicable capabilities for routing, filtering, retries, dead-letter handling, idempotency, replay, and monitoring.

Event-driven automation must not be used to circumvent transactional consistency or module ownership rules.

## 9. SLA and Escalation Management

SLA definitions provide configurable time-based targets for workflow and other business processes.

An SLA may define:

- Target duration
- Warning threshold
- Escalation levels
- Business calendar
- Applicable conditions
- Effective period

Time calculations may account for configured working hours, working days, shifts, holidays, and time zones.

Escalation may notify users or roles, reassign work, change priority, or invoke another configured workflow action where permitted.

SLA measurements and escalation history must remain auditable.

## 10. Process Monitoring and Analytics

Workflow monitoring provides operational visibility into workflow instances, tasks, approvals, SLA performance, automation, exceptions, workload, and throughput.

Useful metrics include:

- Cycle time
- Processing time
- Waiting time
- Queue length
- Throughput
- Completion rate
- Automation rate
- Exception rate
- SLA compliance

Bottleneck and optimization analysis may identify delayed activities, approval delays, resource constraints, SLA violations, failures, and rework.

Optimization recommendations are advisory unless an explicit authorized automation policy makes them actionable.

Workflow analytics must not become a second source of truth for the business records owned by ERP modules.

## 11. RPA Integration

The architecture may integrate with external Robotic Process Automation (RPA) systems for repetitive, rule-based work such as data entry, document processing, legacy-system interaction, or other approved automation scenarios.

RPA bots must be treated as managed automation identities with controlled permissions, ownership, lifecycle, monitoring, and auditability rather than ordinary human users.

RPA integration does not imply that an RPA product or vendor is part of the ERP implementation unless explicitly selected elsewhere.

## 12. Low-Code Automation

The architecture may support governed low-code configuration for workflows, forms, rules, integrations, dashboards, and reusable components.

Any low-code capability must preserve:

- Authorization
- Versioning
- Testing
- Environment promotion
- Approval/governance
- Auditability
- Security validation

Low-code configuration must not bypass the normal module ownership and architectural boundaries.

## 13. Integration Boundaries

Workflow may be used by the active ERP modules, including:

- Finance
- Procurement
- Sales
- Manufacturing
- Inventory
- HR
- CRM
- Quality Management
- Asset Maintenance
- BI/Analytics where workflow-related orchestration is required

The workflow capability may also integrate with platform services such as identity/access management, notifications, document management, integration services, search, and AI services where those services exist in the canonical architecture.

Workflow coordinates domain operations but does not directly modify another module's persistence layer.

Examples:

- A Procurement workflow may approve a purchase transaction, but Procurement owns the purchase record.
- A Finance workflow may approve a financial transaction, but Finance owns the accounting record.
- A Quality workflow may route an NCR/CAPA action, but Quality owns the quality record.
- A Maintenance workflow may approve a work order, but Asset Maintenance owns the maintenance record.

## 14. Security and Auditability

Workflow/BPM must follow the central security architecture.

Applicable controls include:

- Role-based authorization
- Attribute/context-aware authorization where required
- Delegation controls
- Segregation of duties
- Electronic signatures where required and actually implemented
- Immutable/auditable decision history
- Tenant isolation, with Branch authorization where required

Workflow configuration itself requires authorization. A user must not be able to alter an approval or policy definition merely because they can execute a workflow.

## 15. Tenant and Branch Scope

Workflow definitions, rules, approval matrices, SLAs, assignment policies, and other configurable behavior must respect the ERP's tenant and organization model.

Organization-specific behavior should be represented as configuration/data where the architecture permits it rather than hard-coded into shared workflow code.

## 16. Reporting

Workflow reporting may include:

- Workflow dashboards
- Pending approvals/tasks
- SLA compliance
- Escalations
- Approval cycle time
- Task performance
- Automation performance
- Process throughput
- Bottleneck analysis
- Exception/failure reporting

Reporting must respect authorization and tenant boundaries.

## 17. Scalability and Reliability

The architecture should support short-lived and long-running workflows, retryable asynchronous work, and horizontal scaling where required by the actual deployment.

Scalability decisions must follow the repository's infrastructure and platform architecture rather than assuming cloud, hybrid, distributed execution, or a specific workflow vendor.

Long-running workflows must persist sufficient state to resume safely after recoverable failures.

## 18. AI and Automation Extensions

The architecture may support future capabilities such as:

- AI-assisted workflow design
- Intelligent task routing
- Process optimization
- Process mining
- Conversational workflow assistance
- Autonomous compliance monitoring

These are architectural extension points, not claims that the capabilities are currently implemented.

AI-generated workflow changes must not be published automatically where they could alter authorization, financial controls, compliance rules, or other high-impact behavior without the required human governance.

## 19.1 Current Implementation Alignment

The repository treats Workflow/BPM as a single canonical platform capability for configurable approvals. Procurement Purchase Order approval and the bounded HR and Sales profiles authorized by ADR-0043 use the canonical workflow service. Procurement's former module-local approve/reject HTTP actions and approval permissions are removed; submit/cancel remain domain lifecycle operations, while approval decisions are applied back to Procurement through explicit workflow integration methods.

HR and Sales retain their domain lifecycles; Workflow coordinates approval decisions and each module applies outcomes through registered application-service callbacks. Manufacturing Work Order Scheduling is not currently an authorized Workflow/BPM integration: its prior unregistered call was removed. Adding it requires an explicit ADR scope extension and a verified callback.

Workflow permission enforcement and permission grouping are separate concerns. Route authorization derives the tenant module gate from the `workflow.*` permission key, while the stored permission `module_code` groups permissions in management views. Because `workflow` is a separately catalogued, non-core module, its tenant permissions are grouped under `workflow`; migration `0029_workflow_permission_module_group` corrects existing rows. This metadata correction does not change the module gate.

Newly bootstrapped tenants receive only catalog modules marked `is_core=true`.
Non-core modules require explicit tenant-level enablement; catalog presence and
subscription-plan data do not imply an entitlement, and no plan-to-module
mapping is defined. The application bootstrap, tenant-insert database trigger,
and custom-tenant seed path follow this selected policy. Workflow is a separate
non-core catalog module and is therefore not enabled by default. HR is
non-core under migration `0031_hr_optional_module`, which corrects the
classification introduced by `0016` without rewriting existing tenant grants.
Migration `0030_core_only_tenant_module_defaults` continues to determine
future bootstrap behavior from the catalog's core flag. ADR-0010 defines this
core-only default and requires review when a module's `is_core`
classification changes. Backend CI
[run 46820029261](https://github.com/Sachin-Salgar/ERP/actions/runs/46820029261)
passed PostgreSQL integration (31 files/45 tests) and all configured Browser
E2E steps on commit `cd6cf4837083344d1c83ef83bc78f26ca728e5f3`, including the
new HR optional-entitlement proof. Local PostgreSQL validation remains
unavailable because `TEST_DATABASE_URL` is not configured. Workflow and HR
are both optional for new tenants.

Module-local lifecycle/state transitions are not themselves considered separate workflow engines. A module may retain domain invariants and state transition logic, but configurable approval routing, human approval tasks, decision history, and approval policy must use the canonical Workflow/BPM capability.

New modules must integrate with the canonical workflow contracts rather than introducing module-specific approval engines or approval endpoints. Where a domain needs a lifecycle state that the generic workflow outcome model does not yet represent, the domain state must be extended explicitly rather than mapping an unrelated workflow outcome such as RETURN to an incorrect business status.


## 20.1 Canonicalization Audit — 2026-09-19

The implementation has been tightened so approval routing is not exposed through module-local approval endpoints or permissions.

- Procurement Requisition and Purchase Order approval/rejection are initiated by submission and, when a published canonical workflow exists, resolved by the Workflow/BPM task decision. Their domain services retain only domain lifecycle operations such as submit and cancel plus the explicit workflow decision callback.
- Procurement Receipt retains domain completion/cancellation behavior; its former generic `/workflow` endpoint and `purchase.receipt.workflow` permission are removed because it was a module-local transition surface rather than a canonical BPM workflow.
- Sales Return approval/rejection is exposed through the canonical workflow request/task path. The module retains inspection, processing, closing, and cancellation as domain lifecycle operations. The former direct approve/reject permission surface is removed.
- Legacy approval permissions are removed by migration `0014_remove_legacy_workflow_permissions.sql`, including existing role assignments to those permissions.
- New modules must not add `approve`, `reject`, or generic `workflow` endpoints for configurable approvals. They must register a canonical Workflow/BPM operation and a domain callback/handler while keeping domain invariants in the owning module.

This establishes the repository rule: **one canonical Workflow/BPM engine; many domain lifecycle implementations; no module-local configurable approval engine.**

## 19. Implementation Rules for AI-Assisted Development

AI-assisted implementation must:

1. Reuse the canonical platform workflow capability rather than creating another workflow engine inside a business module.
2. Follow established module contracts and integration boundaries.
3. Never directly access another module's persistence layer to perform workflow actions.
4. Preserve tenant, organization, authorization, and audit requirements.
5. Preserve workflow-definition and running-instance version semantics.
6. Treat configurable business rules as policy, not as permission to bypass domain invariants.
7. Avoid introducing Project Management as a dependency because that module has been removed from the current architecture.
8. Avoid inventing external RPA, BPM, messaging, notification, or AI vendors.
9. Do not claim compliance, availability, scalability, or implementation of a capability merely because this architecture permits it.
10. **STOP and ask** when requirements are ambiguous, contradictory, or materially affect security, authorization, financial controls, data ownership, or architectural boundaries.

## 20. Summary

Workflow/BPM is a reusable enterprise orchestration capability within the modular-monolith ERP architecture. The platform owns workflow execution capabilities, while business modules remain authoritative for their domain records and define how those capabilities are used.

The architecture supports configurable workflows, human tasks, approvals, business rules, SLAs, event-driven automation, monitoring, RPA integration, and governed low-code extensions without turning those capabilities into independent business systems or bypassing module ownership.

## 20. Implementation Audit — 2026-09-19

The repository audit distinguishes the documented target architecture from executable implementation. Procurement already contains module-local requisition and purchase-order state-transition endpoints (`workflow`, `submit`, `approve`, `reject`, `cancel`) and downstream approval-state enforcement. Before this change there was no shared executable Workflow/BPM definition/instance/task/decision persistence layer.

This branch now adds the canonical shared workflow foundation in migration 0013 and the corresponding repository/service/HTTP routes. Workflow definitions are tenant-scoped, versioned, publishable, and keyed by document type + action + optional branch scope. Published definitions create sequential role-based approval tasks. Decisions support APPROVE, REJECT, and RETURN; requester self-approval is blocked; duplicate decisions by the same user are blocked; required approval counts and sequential steps are enforced; completed approval invokes a registered domain handler.

At the time of this 2026-09-19 audit, Manufacturing Work Order Scheduling was described as the first bounded integration. Subsequent scope reconciliation against ADR-0043 found that no Manufacturing profile or callback had been approved or registered. That unsupported call has been removed; the current implementation status is recorded in section 19.1 and ADR-0043.

This is deliberately not represented as a second manufacturing approval engine. The configurable policy lives in the shared Workflow/BPM layer. Additional domain operations must register an approved-operation handler before a workflow definition can safely gate that operation. Rich expression-based conditional routing, delegation/escalation, SLA timers, notifications, and a dedicated Flutter workflow designer are not claimed as implemented by this slice.
