# ADR-0032: Sales Discount Minimum Policy

**Date**: 2026-09-05
**Status**: Approved
**Scope**: Tenant-scoped Sales discount rules and server-resolved document snapshots

Sales owns reusable discount rules until Workflow/Pricing modules exist. Rules
are tenant-scoped, percentage-based, non-stacking, effective-dated, and
must be explicitly published. No automatic tax or accounting effect is made;
documents consume a server-resolved rule snapshot in a later integration.
