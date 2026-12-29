# RADMIO security boundary review

Base dee92f0 includes four local commits after origin/main. The draft includes those prerequisites. No hosted database was inspected.

```mermaid
flowchart LR
 Browser -->|HttpOnly cookie| Next[Next.js API]
 Next -->|digest lookup and role check| User
 User --> Gateway
 Gateway -->|allowlisted reads| Prisma
 Gateway -->|redacted context| Model
 Model -->|untrusted structured draft| Review
 Review -->|bound approval| Sender
 Sender --> Provider
 Prisma --> DB[(PostgreSQL)]
```

The diagram describes the inquiry path. The server owns policy and integration tokens. Legacy Prisma calls, worker jobs and the connector service are separate trust boundaries. Only the reply review transaction uses the new scoped adapter so far. The SQL migration is for isolated evaluation only. Enabling forced policies in the current deployment would block unscoped requests.

## Initial findings

- lib/security.ts used synchronous scrypt. app/api/auth/route.ts persisted bearer tokens in Session.id. The upgrade moves work off the JS event loop, raises the cost for new hashes and digests session identifiers.
- lib/orchestrator.ts accepted any pairing of a valid agent and tool. lib/gateway.ts now evaluates the pair before tool selection. This covers orchestrated calls and inquiry drafting, with gaps described in AGENT_SECURITY.md.
- lib/beta-workflow.ts accepted a status alone. The review and send paths now bind a snapshot, expire it and conditionally claim it.
- prisma/bootstrap.postgres.sql and upgrades relied on tenant filters without forced RLS. The proposed migration adds database constraints and policies. Legacy data paths still need conversion.
- npm audit reported four high findings in the mail parsing dependency tree. See TEST_REPORT.md for the final scan.
