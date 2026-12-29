# Security draft verification · 2026-12-29

The release gate remains closed. Tests used synthetic records locally. No production migration, deployment or provider delivery was performed.

| Check | Evidence |
|---|---|
| Application suite | 27 passed, 0 failed, 0 skipped with TEST_LOCAL_RC and TEST_LOCAL_GMAIL enabled and TEST_URL on loopback port 3015, using a disposable SQLite database. Includes legacy password verification, session digests, tool policy, context filtering, approval binding, concurrent Gmail claim and wrapping-key rotation. Gmail and social requests use fixtures. |
| PostgreSQL server | PostgreSQL 19 Windows test distribution, isolated cluster on loopback port 55439, node-postgres pool of one. scripts/security-db.mjs passed with SET ROLE rm_app and rm_worker. Same-tenant writes succeeded. Foreign rows were invisible to reads, updates and deletes. Cross-tenant inserts failed with 42501 and foreign references with 23503. No scope remained after commit, rollback or pool reuse. |
| Embedded PostgreSQL | npm run test:postgres and npm run test:rls passed in PGlite. Legacy backfill, vector dimensions, ACLs, tenant policies and role restrictions checked. Native server test excluded pgvector. |
| Source checks | npm run lint and TypeScript noEmit passed. Both Next production builds compiled and generated 19/19 pages. PostgreSQL build used a nonconnecting build URL. |
| Dependencies | Initial npm audit reported 4 high findings in the mailparser dependency chain. Updated lockfile to mailparser 3.15.17 and related packages. A transient audit endpoint failure was retried. Final npm audit reported zero known vulnerabilities. |
| Git review | Reviewed changes since dee92f0 and scanned outgoing revisions for common credential patterns, database URLs and sensitive filenames. This heuristic is not exhaustive. |

The initial handoff regression was fixed by retaining shared workspace notes and an operations summary for marketing without a customer context. A build while npm was replacing dependencies temporarily failed to resolve linkify-it. Both builds passed after installation completed.

## Reproduction and limits

Use the isolated HTTP setup in PHASE2.md. For the additional native database test install pg in a test-only directory, set NODE_PATH to its node_modules, provision an empty database named radmio_disposable on a disposable local cluster at 127.0.0.1 port 55439, and set PGPASSWORD for the postgres test administrator. Run npm run test:rls with RADMIO_TEST_PG=local. Destroy only the isolated test cluster afterwards. This script creates roles and schemas. Never point it at a shared instance.

The native fixture switches roles using an administrative test connection. It does not establish that a hosted login has safe memberships. No production pooler, live external integrations, full authenticated PostgreSQL application run, restore drill, independent penetration test or monitoring deployment was verified. The staged tables are snapshots. See MIGRATION_PLAN.md before any rollout.
