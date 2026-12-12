# RADMIO

**Your AI team. Real results.** A product by **Radman Labs**.

Working English B2B AI workforce MVP built with Next.js App Router, React, TypeScript, Tailwind CSS and Prisma. Includes responsive light/dark UI, authentication, tenant-scoped persistence, Support/Sales/Operations workflow, command center, inbox, CRM, knowledge base, tasks, approvals, audit logs, analytics and integration status.

## Run locally

Requires Node.js 22+ and npm. From this directory:

```sh
npm ci
# Copy .env.example to .env if it does not exist
npm run db:setup
npm run dev
```

Open http://localhost:3000. Click **Launch private demo** for a fresh workspace with sample knowledge. Or register with your own email and a password of 12–128 characters. New registered workspaces start empty; add knowledge first. The included .env contains only local demo settings, no credentials. Use the same hostname consistently for origin checks.

## Try the complete workflow

1. Launch private demo and open Command Center.
2. Submit the prefilled inquiry about Growth pricing and onboarding.
3. Support retrieves matching tenant knowledge and drafts a sourced response. Sales saves a lead (deduplicated by exact email). Operations creates a follow-up due in 24 hours. The database transaction also creates an approval and audit entry.
4. Review the draft and sources in Approvals. Approve or reject it.
5. Approval updates the inbox to **demo delivered**. No email is sent. Check CRM, Tasks, Analytics and Audit Logs. Mark the follow-up complete.

All metrics are computed from workspace records. No invented revenue or time-savings figures. Knowledge and tasks can be added from their views. Search filters each record view. Agents execute on demand, not continuously.

## Real AI (optional)

Set server environment variables and restart:

```dotenv
GROQ_API_KEY=your-provider-key
AI_BASE_URL=https://api.groq.com/openai/v1
AI_MODEL=openai/gpt-oss-20b
```

GROQ_API_KEY is read first; AI_API_KEY remains supported for compatible providers. Put the key in a named environment assignment, not as a bare line. The same adapter supports OpenAI-compatible chat completion endpoints. Provider keys stay on the server. Without a key, deterministic demo templates quote relevant knowledge. With a key, the server supplies retrieved documents and requests a grounded draft. This is keyword retrieval, not embeddings. Provider failures return an error before any workflow records are committed; there is no silent fallback. Groq live AI was verified with the user-supplied local key and the available `openai/gpt-oss-20b` model. No key is included in the source archive. The prior Llama model was not available to this account, so the default was updated after querying Groq’s models endpoint. AI output is untrusted and always requires human review. Retrieved text may include irrelevant statements; this MVP does not guarantee factual accuracy or resistance to prompt injection. A configured provider receives the submitted inquiry and retrieved documents; use sample data until your provider terms are approved.

## Updated interface

The original RADMIO design now includes an ink sidebar, warm violet dashboard, animated agent network, staggered card entrances, hover and press feedback, animated real counters, SVG activity chart with 7/30-day filters, completion ring, searchable command palette (Ctrl/Cmd+K), actionable workforce cards, notifications, mobile bottom navigation, a real waiting state, and persistent theme selection. All continuous decorative motion is disabled under the system reduced-motion preference. Charts and metrics use tenant records, never invented performance data.

Integration and Settings screens include **Test live connection**, which makes one real sample request through the server. It sends no customer data and reports provider/model/latency without revealing the API key. All outbound customer delivery remains simulated.

Design references informed interaction hierarchy and navigation, not copied assets or source code: [Linear](https://linear.app/features) and [Vercel dashboard navigation](https://vercel.com/changelog/dashboard-navigation-redesign-rollout). Groq integration follows [official OpenAI compatibility](https://console.groq.com/docs/openai) and [model documentation](https://console.groq.com/docs/models).

## Database

SQLite makes the local demo runnable without infrastructure. Prisma persists users, tenants, sessions and indexed tenant-scoped records. Individual domain payloads are stored as serialized metadata in a generic Record model for this MVP.

For PostgreSQL, change `provider = "sqlite"` to `provider = "postgresql"` in `prisma/schema.prisma`, set DATABASE_URL to a PostgreSQL connection string, run `npx prisma migrate dev --name init` in development, and use `prisma migrate deploy` in deployment. SQLite data is not automatically transferred. A ready PostgreSQL schema is included at `prisma/schema.postgres.prisma`; copy it over schema.prisma before generating. PostgreSQL requires an external running database and has not been tested here. Do not deploy SQLite on an ephemeral or shared network filesystem.

## Verification

```sh
npm test
npm run build
npm start
# In another terminal, PowerShell:
$env:TEST_URL='http://localhost:3000'
npm test
```

Without TEST_URL the HTTP integration test is explicitly skipped. With it, the test creates two isolated demo workspaces and checks unauthenticated access, grounded response generation, lead/task/approval creation, cross-tenant denial, approval replay denial, simulated delivery, task completion, CSRF origin rejection and session revocation. Tests add sample records to the local database.

## Security and limits

Passwords use salted scrypt; sessions use random opaque tokens in HttpOnly, SameSite=Lax cookies with 24-hour expiration. HTTPS requests receive Secure cookies. Mutations enforce same origin. The server resolves the tenant from the session, never client input; all record reads and transitions are tenant scoped. Logs are append-only through the app API, not cryptographically tamper-proof. Every authenticated member is the sole workspace owner; invites, roles and administrative tools are not implemented. Demo login creates a new workspace per click, not a shared public tenant.

This is a local MVP, not ready for unrestricted public exposure. Before deployment add durable distributed rate limiting, verified email, account recovery, session management/cleanup, RBAC, quotas, abuse protection, backups, monitoring, retention/deletion controls and a security review. Demo and registration are currently unrestricted; disable demo by setting DEMO_MODE=false. No password recovery, background scheduler, autonomous agent tools, billing, file uploads, attachment parsing, external CRM sync, OAuth, Slack or email delivery is implemented. Settings reports configuration and toggles appearance; it does not edit provider secrets. Theme and last workspace view are saved locally in this browser. Demo workspaces remain in the database until manually removed.

No trademark or domain clearance is claimed. RADMIO and the slogan are the requested working brand. No external service connection is represented as live unless a server AI key is actually configured; outbound delivery always remains simulated in this MVP.

### Dependency audit

The installed lockfile currently reports four high-severity advisory entries in Prisma 6's CLI/config dependency chain (`prisma`, `@prisma/config`, `effect`, `deepmerge-ts`). The package manager proposes a major Prisma upgrade. They remain unresolved in this delivery; do not expose the development tooling to untrusted input. Upgrade Prisma and revalidate migrations and runtime before production deployment. This is not a clean security audit.

Framework references: https://nextjs.org/docs/app and https://www.prisma.io/docs/orm/v6 .
