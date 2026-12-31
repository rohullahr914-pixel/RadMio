# RADMIO production readiness audit

30 December 2026 · Radman Labs · audit/full-system-testing · baseline b0a7cd8

## Executive decision

**FAIL — Hold production release.** Use the branch for isolated evaluation with synthetic records. The app has working internal journeys, but the staged PostgreSQL policies cannot safely be enabled across the existing application. High concurrency caused repeatable connection refusals. Live delivery, privileged account recovery and several external providers remain unverified. No production data, deployment, merge, public post or customer delivery was involved.

[Machine-readable evidence](qa-evidence.json) includes individual test names, 57 view observations, live timing and load samples. Fixes and regressions are in 9003fdf. Browser, performance and CI harnesses are in 664d8da.

## Test accounting

| Suite | Executed | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Final Node tests including API and workflow checks | 32 | 32 | 0 | 0 |
| Chrome view and viewport combinations | 57 | 57 | 0 | 0 |
| PGlite migration, PGlite policy, native PostgreSQL policy and cold restore | 4 | 4 | 0 | 0 |
| Live specialist introductions, manager report and audio replay check | 8 | 8 | 0 | 0 |
| **Total checks using these denominators** | **101** | **101** | **0** | **0** |

Load experiments are separate. Across 14 bursts including recovery, three had connection failures. The functional totals count one view visit per width and one audio generation plus cache check together. Assertions inside a test, reruns, builds and blocked scenarios do not add to this number. Nine blocked provider groups are listed below. No statement or branch coverage percentage was collected. A synthetic SQLite application run and isolated PostgreSQL engine checks cover different layers.

## Feature inventory and findings

PASS means the described scenario succeeded in the stated environment. PARTIAL means incomplete coverage or functionality. BLOCKED means a prerequisite prevented the live check. NOT IMPLEMENTED means no working path was identified.

| Surface | Status | Scope and limitations |
|---|---|---|
| Landing, demo, sign out, theme and quick search | PASS | Chrome launched a fresh demo at 1440, 820 and 390 px wide, toggled theme, opened search, pressed Escape and signed out. |
| Overview and dashboard | PARTIAL | Rendered without horizontal overflow. No independent reconciliation of every chart or filter. |
| AI Workforce | PARTIAL | All six roles had live and demo responses. Prior turns were retrieved. Model quality and customer-specific delegation are not certified. |
| Command Center and Approvals | PASS | All three browser widths processed an inquiry, edited the draft and approved the saved version in demo mode. Duplicate send protection tested using a fixture. |
| Inbox and CRM | PARTIAL | Inquiry, lead, task and approval persisted. Signed synthetic webhook deduplicated. Kanban interactions, provider receipts and every assignment transition were not exercised. |
| Products & Inventory and Orders | PARTIAL | Import approval, duplicate SKU, quotation and atomic order decrement passed. A direct order changes stock immediately. A separate financial approval gate remains missing. |
| Employees, departments and suppliers | PARTIAL | Screens rendered. Full CRUD, access and lifecycle testing remains. |
| Knowledge Base | PARTIAL | Browser uploaded TXT, PDF, DOCX and XLSX successfully. CSV indexing, JSON extraction, synthetic vector ranking, search, permissions and bad file rejection passed. Upload acceptance alone does not prove extraction quality. Live OCR and embeddings were unavailable. |
| Tasks and Workflows | PARTIAL | Task close, event scheduling, concurrent worker claim, retry and notification checks passed. Hosted cron, prolonged outage recovery, queue lag and sustained drain rate unverified. |
| Social Media Studio | PARTIAL | Saved and approved draft, demo scheduling refusal, simulated one-time publication and receipt. No external post. |
| Research & Growth | PARTIAL | Mock search returned evidence and rejected missing sources. No live search. |
| Website Studio | PARTIAL | Saved project, duplicate rejection and tenant boundary checked. External builder links and clipboard behavior were not exhaustively tested. |
| Analytics and Audit Logs | PARTIAL | Metrics endpoint and audit records exercised. Corrected cross-channel count labels. No complete attribution, tamper-resistance or monitoring verification in the running application. |
| Integrations and Settings | PARTIAL | Rendered across widths. No complete token renewal and reconnect cycle for every account. |
| Account lifecycle | PARTIAL | Register, login, session digest and rotation, expiration, logout, organization creation, team invite acceptance, replay and role restrictions checked. |
| Password reset, privileged MFA and email verification | NOT IMPLEMENTED | Release blockers for privileged access. |
| Text token streaming and Markdown rendering | NOT IMPLEMENTED | Chat returns a completed JSON turn. No dedicated incremental Markdown renderer identified. |
| Live conversational voice | PASS | Disabled by design. Both chat voice entry and legacy endpoint reject requests. Report narration remains enabled. |
| Accessibility, error states and memory | PARTIAL | No final browser errors, page-level horizontal overflow or visible alert in sampled visits. Automated desktop axe scans flagged no violations on the last pass. No screen-reader certification, full keyboard traversal, prolonged heap soak or exhaustive button, modal and empty-state coverage. |
| Deployment and CI | PARTIAL | Local lint, type checking, dependency audit and Next production builds with both Prisma clients passed. The new GitHub workflow has not run on hosted runners. |

## API coverage

15 route paths expose 22 method pairs. The anonymous matrix exercises all pairs including invalid authentication, denied webhooks and failed callbacks. This does not count as valid and invalid authenticated coverage of every variant.

| Endpoint under /api | Methods | Status | Verification |
|---|---|---|---|
| auth | POST | PASS | Registration, duplicate errors, demo, login, logout, expired and rotated tokens |
| workspace | GET POST | PASS | Signed-out optional bootstrap, required authorization, records, task and inquiry transitions |
| beta | GET POST | PARTIAL | Knowledge, queue, review, membership. Live Gmail actions unavailable |
| beta/oauth and beta/oauth/callback | POST and GET | PARTIAL | Denials and failed callback redirect. No consent round trip |
| business | GET POST | PARTIAL | Catalog, sales, drafts, reports and audio. Financial approval gap |
| channels | GET POST | PARTIAL | Auth and malformed input checks. Live validation unavailable |
| connectors and connectors/calendar/callback | GET POST and GET | PARTIAL | Auth, demo boundary, unconfigured callback and mock adapters |
| crew | GET POST | PASS | Six roles, history, replay controls, memory, workflows and metrics in tested cases |
| knowledge | POST | PARTIAL | Scope change, citation and deletion checks. Public crawl not verified |
| provider | POST | PARTIAL | Anonymous denial and provider helper tested. Owner health button not exercised |
| voice | POST | PASS | Disabled endpoint returned 403 |
| incoming | GET POST | PARTIAL | Missing verification denied, signed WhatsApp fixture accepted once |
| cron | GET | PARTIAL | Missing bearer denied. Scheduler and workers tested directly, hosted invocation unverified |

## AI and integrations

Live Groq calls used synthetic prompts in a dedicated test organization. Timings are one observation per role including application overhead, not a percentile distribution.

| Role | Manager | Sales | Marketing | Receptionist | Operations | Support |
|---|---:|---:|---:|---:|---:|---:|
| Milliseconds | 6809 | 1333 | 375 | 1838 | 4798 | 755 |

Groq and ElevenLabs **PASS** for the sampled paths. The separate workload report described zero activity in an empty organization. ElevenLabs returned 443,915 audio bytes and a repeat request returned identical bytes. No accuracy claims about other scenarios follow from this. Manager delegation, synthetic handoffs, memory, source citations, a missing-source rule, provider failures and bounded plan size are covered in part. Hallucination rates, adversarial multi-turn behavior and infinite-loop resilience under sustained failures remain unmeasured.

| Live provider group | Status | Evidence and prerequisite |
|---|---|---|
| Gmail | BLOCKED | OAuth and send fixtures only. Need authorized mailbox, Google OAuth client and registered callback |
| Google Calendar | BLOCKED | Simulated conflict check and creation. Need calendar consent and callback |
| WhatsApp Business | BLOCKED | Signed synthetic event, inventory lookup, lead, task, draft and mock receipt. Need subscribed phone ID, token and Meta secrets |
| Telegram | BLOCKED | Need BotFather token and public HTTPS webhook. No real inbound or reply |
| Facebook and Instagram | BLOCKED | Need authorized Page and professional account, subscribed events and permissions |
| X and LinkedIn | BLOCKED | Mock X publication only. Need authorized user tokens and write access |
| MCP, external API and outbound webhooks | BLOCKED | Simulated protocol and signing checks. Need approved remote destinations |
| Tavily | BLOCKED | Mock evidence only. Need search credential |
| OCR and external embeddings | BLOCKED | Need configured providers and approved sample documents |

Internal CRM was tested separately. No independent external CRM sync, Google Drive import or image generation provider was verified. No provider approval is assumed. Manual token expiration, long-lived reconnects and real delivery failures remain open.

## Database and recovery

Prisma models inspected include Tenant, User, Session, Record, Job, Mailbox, RateBucket, AgentProfile, Turn, Memory, Automation and PostgreSQL Customer, Lead, Task and AuditLog. Legacy Record and Job remain authoritative. The four additional models are staged. Read [migration gates](MIGRATION_PLAN.md) before changing any database.

- **PASS** on synthetic databases. PGlite migration tests exercised pgvector, backfill, trigger and tenant filters. Native local PostgreSQL 19 on loopback used two tenants with app and worker role switching and a single-connection pool. Own writes, denied foreign inserts, invisible updates and deletes, composite foreign keys and context cleanup after commit, rollback and reuse passed.
- **PASS** for the limited recovery drill. Stopped the disposable cluster cleanly, copied its data directory, booted the copy and verified the original task and default-deny read. Both instances were stopped. This is a same-host cold restore. Encrypted offsite backups, pg_dump restore, WAL replay and recovery objectives remain unverified.
- **FAIL** for full application RLS readiness. Only selected code paths establish transaction-local scope. Authentication bootstrap, legacy requests and worker access require conversion. No live application test against a fully enforced production PostgreSQL schema was performed.
- SQLite EXPLAIN used Record_tenantId_kind_idx plus a temporary sort. Workspace responses can include up to 1,000 records. Business lists read up to 500 jobs. Review repeated connector lookups and per-mailbox fetches with PostgreSQL tracing before tuning. No production slow-query log or measured N+1 count was available.

## Performance

A separate local Next production server used a generated SQLite file, 100 synthetic tenants, ten task rows per tenant and distinct preauthorized sessions. All requests read /api/workspace. Client and server shared one Windows machine. No external provider or customer traffic. Percentiles include client waiting and failed attempts. CPU is server process CPU milliseconds across cores, RSS is sampled process memory, and throughput below counts only successful replies.

| Run | Submitted / socket cap | Success | Error rate | P50 / P95 / P99 ms | OK/s | CPU ms | Peak MiB |
|---|---|---:|---:|---|---:|---:|---:|
| Recheck | 100 / 1000 | 100 | 0% | 355 / 384 / 388 | 247 | 844 | 132 |
| Recheck | 1000 / 1000 | 468 | 53.2% | 229 / 1222 / 1247 | 355 | 3531 | 169 |
| Extended | 1000 / 1000 | 482 | 51.8% | 228 / 1302 / 1323 | 345 | 3439 | 174 |
| Extended | 10000 / 1000 | 1487 | 85.13% | 1828 / 3431 / 3961 | 354 | 10390 | 307 |
| Paced | 100 / 100 | 100 | 0% | 308 / 335 / 336 | 281 | 812 | 131 |
| Paced | 1000 / 100 | 1000 | 0% | 1507 / 2858 / 2916 | 338 | 7438 | 178 |
| Paced | 10000 / 100 | 10000 | 0% | 11575 / 21063 / 21859 | 451 | 66703 | 291 |

**FAIL** for reliable high concurrency. The initial non-reusing client completed 1,000 requests with P95 2,577 ms. Two later bursts with connection reuse failed frequently. The final recheck recorded 532 ECONNREFUSED errors. All four ten-request recovery samples succeeded. No successful response had a tenant mismatch. These observations do not isolate a database, listener or OS root cause. Ten thousand queued sessions were tested, without attempting 10,000 simultaneous sockets after failure at 1,000. Repeat with a separate load generator, production-sized PostgreSQL pool and listener telemetry. Do not extrapolate to hosted capacity.

## Security and remediation

Severity reflects release impact and scope. These are local defensive checks and design observations, not an independent penetration test.

| Severity | Status | Evidence and action |
|---|---|---|
| High | FAIL | Database authorization is incomplete across legacy routes. Complete authenticated scope discovery, dual writes and least-privilege worker connections before enforcement. |
| High | FAIL | Privileged account recovery and MFA absent. Enforce verified email and strong second factors before onboarding external administrators. |
| High | FAIL | Order creation changes inventory without separate approval. Introduce an expiring single-use review bound to item, quantity, actor and price. |
| High | PARTIAL | Agent permission pairs, budgets, replay reservation, emergency switch and secret filtering exist. No full independent gateway for every action. Retest indirect prompt injection and customer context boundaries under isolated provider evaluation. |
| Medium | PASS | Report fact construction copied customer identity from order payloads. Restricted new order facts to SKU, quantity and amount. Regression checks stored marketing facts. Old snapshots were not modified. |
| Medium | PASS | Crew accepted the disabled voice mode. Reject it server-side and return voice disabled. Live-mode regression expects 403. |
| Medium | PASS | Malformed channel JSON escaped validation as 503. Parsing now routes it to validation. Negative contract test passed. |
| Medium | PASS | Scheduled summaries labeled every sent reply as Gmail. Replaced the label with channel-neutral wording and verified a Telegram fixture. |
| Medium | PASS | Quick search accessible name omitted visible text. Used the visible label with screen-reader context and improved selected filter contrast. Final axe desktop samples were clear. |
| Low | PASS | Anonymous landing and logout generated expected yet noisy 401 console errors. An explicit optional bootstrap returns only null when signed out. The protected default route still returns 401. |
| Medium | PARTIAL | Access controls, origin checks, credential isolation, request limits, signed webhooks, replay, suspicious text and malformed upload checks passed within their fixtures. SQL parameterization, React escaping and egress validation were reviewed. No comprehensive dynamic SQL injection, XSS, SSRF or credential exposure assurance. |

## Reproduction and next steps

Start from a fresh disposable SQLite database. Follow PHASE2.md for TEST_URL and local test switches. Use npm run db:setup, npm run build and npm start on loopback port 3015. Wait for HTTP readiness before npm test. The earlier attempt before readiness failed four HTTP cases. The final run was clean. Run npm run lint, TypeScript noEmit, npm audit, npm run test:voice, npm run test:postgres and npm run test:rls. Both SQLite and PostgreSQL production builds completed. The database-backed rate bucket test checks two accepted operations followed by denial and a separate accepted key. npm audit returned zero known findings.

Run node scripts/audit-ui.mjs with CHROME_PATH and TEST_URL set. AXE_AUDIT=true requires axe-core on NODE_PATH. QA_FIXTURES optionally points to synthetic v02-test.pdf, v02-test.docx and qa.xlsx. The default browser test uses a generated TXT. Run node scripts/audit-load.mjs only on an isolated machine with port 3098 free. QA_EXTENDED=true enables the 10,000-session batch. QA_PACED=true caps requests at 100 sockets. The script creates a new synthetic database on each run.

Prioritize RLS conversion, privileged authentication, order approval and capacity diagnosis. Then run authorized sandbox provider journeys, load-test queue backlogs and complete assistive-technology, memory and browser coverage. Keep the draft isolated from production.
