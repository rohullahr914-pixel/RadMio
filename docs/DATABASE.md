# Data model and isolation

```mermaid
erDiagram
 Tenant ||--o{ User : owns
 User ||--o{ Session : authenticates
 Tenant ||--o{ Customer : owns
 Customer ||--o{ Lead : qualifies
 Tenant ||--o{ Task : assigns
 Tenant ||--o{ AuditLog : records
 Tenant ||--o{ Record : legacy
 Record ||--o| KnowledgeVector : indexes
 Tenant ||--o{ Job : schedules
```

Tenant represents the organization. Customer identity is currently the exact lead title within a tenant. Customer, Lead and Task are migration snapshots. Legacy writes continue to Record. No shadow data is used for decisions. Other domain tables, membership, agent grants and service identities remain future work.

The SQL phase uses FORCE ROW LEVEL SECURITY, role grants and matching USING and WITH CHECK expressions. Empty scope yields no tenant rows. Session access depends on its user's tenant. RateBucket is global infrastructure. Turn, Lead and optional KnowledgeVector references include the tenant. PostgreSQL defaults to four Prisma connections with a 10 second pool wait. Tune per deployment. The review adapter sets transaction-local context and checks caller membership. Do not expose a raw SQL console to runtime users. A database principal capable of arbitrary SQL can set a custom GUC. RLS here protects against missing predicates, not compromise of the database credential.

Use the Record page index with tenant, kind and descending creation time plus ID as tie breaker. Older views still return bounded lists without full cursor navigation. Expired turns and memories use the existing scheduled cleanup. Archive security logs to a separately controlled store before applying an approved retention schedule.
