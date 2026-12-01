# Farmi: release gate for database and commercial integrity

## Preconditions
- Production remains unchanged until an approved maintenance window and a verified backup exist.
- The connected Farmi-testing project was inactive on 2026-12-01; no active database branch was available.
- Verify the backup plan, the timestamp of the last successful backup and a restore to an isolated database. Do not restore over production.
- Verify the preview's database target before connecting an authenticated account.
- Review the current active administrator count; never change existing user metadata merely to test a migration.

## Deployment order
1. Run the isolated SQL security tests and TypeScript tests.
2. Apply the two security migrations to a non-production database and repeat the authorization tests using real Auth JWTs.
3. Test login, pending accounts, admin status, invitations, password reset, disabling users and concurrent administrator operations.
4. Test sale, purchase, order and quote operations from two independent browser sessions. For the same account and same revision, only one conflicting write should succeed; the other must report conflict and must not print an unconfirmed fiscal invoice.
5. Verify role permissions by module and validate cross-module side effects. The current snapshot is one JSON object per account: RLS alone does not authorize individual fields. Do not claim full per-module enforcement until transactional server operations are implemented and tested.
6. Record backup and rollback evidence before promoting production.

## Remaining architecture work
- Server-acknowledged sale and purchase transactions, server-issued correlatives, idempotency and atomic stock mutation.
- Replace per-account snapshots with an explicit shared-company membership model and granular transaction policies if multi-user shared inventory is required.
- Move account-specific draft and conversation data to scoped cloud storage with conflict detection and explicit legacy-data import.
- Confirm leaked-password protection in Supabase Auth settings.
