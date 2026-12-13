# Verification — December 10, 2026

- `npm run build`: PASS (Next.js 16.5.1, TypeScript).
- Prisma client generation and SQLite schema push: PASS.
- Latest `TEST_URL=http://127.0.0.1:3000 npm test` against a production build connected to hosted PostgreSQL: **6 passed, 0 failed, 0 skipped**.
- Password test: randomized salt, valid and invalid password verification.
- Retrieval test: relevant sources only; no-match case returns no sources.
- HTTP integration test: authentication requirement; fresh demo tenants; complete customer inquiry workflow; stored knowledge sources; lead/task/approval/audit creation; tenant isolation on reads and writes; invalid and repeated approval transitions; simulated delivery; task completion; origin rejection; logout revocation; registration and password login.
- Dependency audit: four high-severity entries in Prisma CLI/config chain, unresolved. See README.
- AI adapter test: Groq key configuration, expected endpoint/auth/body, mocked success, sanitized 401/429 errors, empty-response rejection, and deterministic fallback when unconfigured: PASS.
- Browser workflow: demo login → command palette → knowledge → command center → live inquiry → approval → overview → theme toggle/reload → mobile task completion: PASS. Browser page errors: 0.
- Responsive checks: all 12 views at 360, 390, 768 and 1440 px: **48 checks, 0 horizontal overflows**. Mobile dock layout corrected and inspected.
- Theme persistence after reload: PASS.
- Browser review: bundled runtime failed to initialize, so local Playwright with Chrome was used. Desktop, mobile, login and dark screenshots were captured from the final production server. Development screenshots were visually inspected.
- axe WCAG 2 A/AA scan after contrast corrections: **0 detected violations** on login, light overview and dark overview. This bounded scan is not a full accessibility certification.
- Reduced-motion preference used for screenshots; CSS disables decorative motion under that preference.
- Live Groq: VERIFIED. The supplied key was accepted by Groq's models endpoint. The old Llama model returned model_not_found; configuration/default changed to the available `openai/gpt-oss-20b`.
- Live server connection check: HTTP 200; Groq; `openai/gpt-oss-20b`; 511 ms for one sample request (not a latency guarantee). A browser-submitted inquiry generated a live draft and completed the workflow.
- User's Desktop file unchanged. The key is stored only in the ignored local server `.env`; it is not printed or packaged. Production browser bundle scan: 0 matches for the actual key.
- Hosted PostgreSQL: VERIFIED for registration, login, session persistence, duplicate-email rollback, tenant isolation and the full approval workflow. Supabase uses a private application schema, restricted runtime role, and strict CA-verified TLS. The schema selection script preserves local SQLite support.
- Outbound external messaging remains unimplemented and simulated.

## Hosted signup and Google Tag Manager update

- Before the fix, Vercel had no environment variables and a valid registration returned a generic 400. The missing database connection was the identified infrastructure cause.
- Configured encrypted production DATABASE_URL and Groq key without putting credentials in Git. Added automatic schema generation during build and a fail-fast check for missing/SQLite serverless database configuration.
- Registration now creates tenant, account and session in one transaction; duplicate email returns 409, bad login returns 401, validation returns 400, storage errors return a sanitized 503.
- Browser signup, reload persistence, logout/login and duplicate-email error: PASS against the hosted PostgreSQL connection.
- Google Tag Manager GTM-NQ54F525 requested from the browser; data layer starts once, gtag is defined, no test account email in the data layer, and no page errors. Container network request was intercepted in this deterministic browser test. Separate request to the real Google container returned HTTP 200 JavaScript.
- No claim is made about tags/conversion settings inside the Google container.

No production readiness, legal clearance, or live delivery claim is made.
