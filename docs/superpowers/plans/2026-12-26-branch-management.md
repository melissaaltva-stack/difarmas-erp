# Farmi Branch Management Implementation Plan

> For agentic workers: use superpowers:executing-plans task-by-task.

Goal: Add actual centralized branch administration, then safely enable operational isolation.
Architecture: Existing singleton inventory remains authoritative for the principal while branch-aware writes are constructed. The central directory records stable identities; new branches are pending operations and do not become a sales or stock context until all relevant write paths are validated.
Tech stack: PostgreSQL/Supabase, React/TypeScript, Vitest, Chromium.
Spec: docs/superpowers/specs/2026-12-26-branch-management-design.md

## Constraints
- Testing only; principal DIFARMÁS receives current inventory; new branches zero.
- No existing stock, fiscal sequence, users, or history changed by directory installation.
- Server authorization via current ERP role; no browser-only permissions.
- No operational switching before all backend writes, caches, reports and docs are branch-aware.

## Review focus
1. Non-admin cannot create/edit or enumerate unassigned pending branches.
2. Duplicate case-insensitive name/code, malformed fields, principal changes rejected.
3. Catalog and stock unchanged by directory operations; pending branches cannot masquerade as operating stock.
4. Older client/RPC cannot bypass eventual isolation.
5. Switching accounts/reload cannot display another user's cached data.

### Task 1: directory and UI, no operational switch
- [ ] SQL experimental migration private.farmi_branch_directory: stable UUID, unique case-insensitive name/code, location, principal, timestamps; one principal. Admin create/edit RPC, authenticated read only principal for other authorized users; new branches pending, no stock operations. Derive principal stock from singleton, do not copy.
- [ ] Isolated test supabase/tests/branch_directory.sql: permissions, duplicate input, principal invariants, snapshot unchanged.
- [ ] Run migration/test in isolated PostgreSQL and verify security.
- [ ] src/services/branchDirectory.ts strict parser/read/save; unit tests unauthorized/malformed payload, principal/pending distinction. src/components/BranchDirectory.tsx header dialog and central directory, new/edit branch, honest limitation. No persistent browser cache and guard user changes.
- [ ] E2E fixture with synthetic branches: show principal, create/edit pending, duplicate rejected, no pending operations. Verify unit/design/build/browser. Publish directory only after DB permission checks; never claim isolation complete.
### Task 2: branch inventory
- [ ] Add normalized stock, lots and movement ledger; common catalog. Reconcile existing stock to principal under lock, zero new branch; validate fingerprints and lot totals. Test conservation including transit.
- [ ] Explicit branch ID to writes, current assignment/role check, revision/idempotency, atomic dispatch/receive by lot. Guard old APIs for switching.
### Task 3: operations
- [ ] Scope POS, invoice, reservations, purchase, returns, loss, fraction, payments, cash, workspace, filtered history. Preserve fiscal counters, document attribution. Assignment permissions, per-account/branch cache/drafts, all SQL validators including compact/delta paths.
- [ ] Concurrent multi-branch and same-branch writes, consolidated reports, backup restore.
### Task 4: activation
- [ ] Browser roles, switching, stock isolation, receipt, returns/edit, reports, billing/print, no late write.
- [ ] Testing-only release and activation; reconcile inventory, documents, counters and users. Main untouched.
