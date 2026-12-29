# Threat model

| Boundary | Control verified or implemented | Remaining exposure |
|---|---|---|
| Browser to API | Cookie digest, expiry, same origin checks, role checks and rate buckets | Privileged MFA, account recovery, email verification and continuous rotation pending |
| Model to tools | Strict pair allowlist and bounded outputs | Partial gateway coverage and indirect prompt injection |
| Customer input to retrieval | Tenant predicates, document restrictions and heuristic blocking | Sensitive text may survive filters and memory may be poisoned |
| Worker to providers | Existing encrypted vault, provider receipts and conditional reply claim | Token lifecycle and other approval paths need review |
| Connection reuse | Transaction-local context and database policy fixture | Existing routes are not ready for forced RLS |
| Database to audit | Append-only grants and immutable legacy audit trigger in staged SQL | Separate log sink, alerting and telemetry pending |

Keep arbitrary URLs out of tool definitions. Existing connector transports restrict hosts and network destinations. No comprehensive SSRF, XSS, CSRF, upload, denial-of-service or SQL injection certification is claimed. Treat all prompt inputs and generated output as untrusted.
