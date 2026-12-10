# Architecture Index

## Implementation Guide

This index is not the full contract. Do not implement from this file alone; follow the artifact paths below.

### Global artifacts

- `unit_graph.yaml` — all implementation agents: locate trigger, current source anchors, shared references, and caller dependencies.
- `migration_boundary.yaml` — all implementation agents: use `must_rewrite` and `copy_as_is`; source anchors are not rewrite instructions. Keep existing MongoDB data.
- `wire_contracts.yaml` — API agents: filter by `unit`; preserve existing request/response/auth/error contracts where marked `must_preserve`.
- `shared_modules.yaml` — agents touching common Express wiring or auth middleware: filter `used_by_units`; preserve listed fields and role-neutral authentication behavior.
- `cross_unit_state.yaml` — auth/API/frontend agents: filter flows where writer or reader matches the assigned unit; preserve JWT and bearer-header propagation.
- `data-model.md` — all persistence agents: records only the current User and Complaint models and observed data count; it is not a target schema redesign.
- `project-structure.md` and `tech-stack.md` — all agents: baseline package layout, current source organization, actual dependency versions, and missing integrations.
- `plan.md` (one level above `artifacts`) — project sequence, compatibility guarantees, and gates.
- No `seams.yaml` was produced: no deliberate partial-migration cut point was identified in the existing source.

## Unit Implementation Guide

### Unit: `frontend-experience`
- External trigger: React SPA at `/`; current intro/auth and citizen workspace sections are state-driven, not separate routes.
- Must read:
  - `units/frontend-experience/behavior.yaml` — current visible branches, loading/error states, and side effects.
  - `units/frontend-experience/bindings.yaml` — React root and hardcoded API setting.
  - `units/frontend-experience/unit_decomposition.yaml` — advisory only; retain `commit: false`.
- Relevant global rows: contracts where `unit` is `account-api` or `complaints-api`; state flows where writer or reader is `frontend-experience`.
- Before DONE: report artifact paths read, preserved auth/complaint/profile behavior, changed route/UI contracts, tests, production build, and any deferred provider integration.

### Unit: `account-api`
- External trigger: `/api/auth/register`, `/api/auth/login`, `/api/auth/me`.
- Must read:
  - `units/account-api/behavior.yaml` — validation, password hashing, JWT and profile update behavior.
  - `units/account-api/bindings.yaml` — Express mount, auth middleware and JWT secret.
  - `units/account-api/unit_decomposition.yaml` — advisory only; retain `commit: false`.
- Relevant global rows: `wire_contracts.yaml` entries for `account-api`; shared modules where `used_by_units` includes `account-api`; cross-state flows touching `account-api`.
- Before DONE: report artifact paths read, preserved auth/profile contracts, server-side role checks added, test/build evidence, and unresolved security/configuration items.

### Unit: `complaints-api`
- External trigger: `GET/POST /api/complaints`.
- Must read:
  - `units/complaints-api/behavior.yaml` — current owner-scoped list, create, validation, and error behavior.
  - `units/complaints-api/bindings.yaml` — route mount and required authentication.
  - `units/complaints-api/unit_decomposition.yaml` — advisory only; retain `commit: false`.
- Relevant global rows: `wire_contracts.yaml` entries for `complaints-api`; shared modules where `used_by_units` includes `complaints-api`; cross-state flows touching `complaints-api`.
- Before DONE: report artifact paths read, preserved existing complaint behavior/data, lifecycle/history operations implemented, authorization checks, and integration-test evidence.

### Unit: `health-api`
- External trigger: `GET /api/health`.
- Must read:
  - `units/health-api/behavior.yaml` — fixed response and no database side effects.
  - `units/health-api/bindings.yaml` — route declaration and PORT configuration.
  - `units/health-api/unit_decomposition.yaml` — advisory only; retain `commit: false`.
- Relevant global rows: `wire_contracts.yaml` entry for `health-api`; shared Express module row.
- Before DONE: report artifact paths read, preserved health response, and deployment health-check evidence.
