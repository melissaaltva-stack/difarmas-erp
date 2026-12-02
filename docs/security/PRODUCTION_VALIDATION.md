# Farmi: release gate for database and commercial integrity

> Historical planning document. For verified implementation status and open release gates as of 2026-12-02, see [FINAL_AUDIT_REPORT.md](FINAL_AUDIT_REPORT.md). The architecture notes below describe earlier pilot conditions, not the current verified implementation.

## Preconditions
- Production remains unchanged until an approved maintenance window and a verified backup exist.
- Farmi-testing is an isolated project used for SQL verification; confirm it is active and that the preview points to it before any test. Never use commercial credentials in the pilot.
- Verify the backup plan, the timestamp of the last successful backup and a restore to an isolated database. Do not restore over production.
- Verify the preview's database target before connecting an authenticated account.
- Review the current active administrator count; never change existing user metadata merely to test a migration.

## Deployment order
1. Run the isolated SQL security tests and TypeScript tests.
2. Verify all pending migrations against Farmi-testing and repeat authorization tests using real Auth sessions; simulated JWT claims in SQL and mocked browser sessions are not a substitute.
3. Test login, pending accounts, admin status, invitations, password reset, disabling users and concurrent administrator operations.
4. Test sale, purchase, order and quote operations from two independent browser sessions. For the same account and same revision, only one conflicting write should succeed; the other must report conflict and must not print an unconfirmed fiscal invoice.
5. Verify role permissions by module and validate cross-module side effects. The current snapshot is one JSON object per account: RLS alone does not authorize individual fields. Do not claim full per-module enforcement until transactional server operations are implemented and tested.
6. Record backup and rollback evidence before promoting production.

## Remaining architecture work
- Server-acknowledged sale and purchase transactions, server-issued correlatives, idempotency and atomic stock mutation.
- Replace per-account snapshots with an explicit shared-company membership model and granular transaction policies if multi-user shared inventory is required.
- Move account-specific draft and conversation data to scoped cloud storage with conflict detection and explicit legacy-data import.
- Confirm leaked-password protection in Supabase Auth settings.

## Shared inventory pilot cutover
- Only after initialization, verify the isolated preview is using the shared RPC and then execute `supabase/operations/activate_shared_inventory.sql` in the intended database. This revokes authenticated direct table access, so older clients cannot keep writing separate inventory or bypass module checks. Do not run the cutover as a routine migration on production.
- A rollback must reconcile current shared stock and movements with the personal snapshots; merely granting legacy access again would expose stale inventory. Keep the old clients blocked until a reviewed migration or recovery plan is approved.
- CI exercises a logical pg_dump and pg_restore on a separate disposable PostgreSQL database, compares the synthetic data and privileges, and verifies the restored RPC. This is not a backup of the commercial database, nor proof of the provider's full Auth/Storage recovery. Verify production backup retention and perform an authorized independent restore before release.

## Browser and performance gate
- The Browser smoke workflow runs Chromium against a synthetic Supabase endpoint intercepted by Playwright. It checks desktop light/dark mode, mobile navigation, POS acknowledgment before print, and rejected-write behavior. No real account or database is accessed. This is not physical printer validation or a live Auth test.
- Barcode camera decoding and Excel parsing are loaded on demand, avoiding their eager download during everyday POS/inventory use.

## Commercial reconciliation gate (2026-12-01)
- Execute `supabase/operations/production_preflight.sql` using read-only database access before any maintenance operation. The aggregate report detects malformed arrays, catalog identity and stock conflicts, overlapping movement identifiers, missing product/financial references, duplicate invoice numbers, legacy unnumbered sales, and sales without lines. Do not interpret a clean count as proof of correct stock.
- Identify the authoritative account or physical quantity for every code, including products absent from the latest snapshot. Never sum duplicated inventory. Confirm cost, presentation and barcode identity where they differ.
- Preserve all original per-account snapshots, invoices, purchases, and movement history; never synthesize fiscal correlatives for historical sales. A historical product absent from the active catalog needs explicit archival/mapping treatment rather than deletion of historical documents. Shared inventory overlays per-account movement arrays; archive original movements and explicitly reconcile duplicates before cutover.
- Freeze commercial writes during the approved maintenance window, capture the source revision/time and verify a full backup and an independent restore. Re-run the preflight after the freeze; changes since review invalidate the reconciliation.
- Verify the invoice sequence/CAI against actual commercial configuration. Review outstanding orders and liabilities. Sales and finance histories remain per-account in the pilot, not unified company reporting.
- Obtain operator approval of the reconciled catalog, inventory history, backup evidence, rollback plan, and live two-account/physical printing checks. Do not initialize or enable production until these gates are met.
- The connected tools do not expose a full commercial backup download or independent restore. Use the official Supabase backup procedure or a locally controlled logical export and restore; do not paste database secrets into chat or store customer snapshots in GitHub.
