# RADMIO Business OS · Phase 2 release candidate

This is a local evaluation build. Use synthetic customer data until the provider and security checks below pass. See [Business OS](BUSINESS-OS.md) for the existing catalog, approvals, website and CRM tools.

## Install and migrate

Use Node 22.13+ and npm. Run `npm ci`. For a fresh local installation copy .env.example to .env, set DATABASE_URL=file:./dev.db and DEMO_MODE=true. Run `npm run db:setup`, `npm run build` and `npm start -- -p 3013`. Open http://127.0.0.1:3013. Keep a separate database for test registrations. Existing Phase 1 SQLite installations can apply prisma/phase2.sqlite.sql directly after backup. It only adds a queue index. Keep existing encryption keys.

## Server configuration

Use independent random secrets for MAIL_TOKEN_KEY, CONNECTOR_TOKEN_KEY and CRON_SECRET. Generate each separately with `node -p "require('crypto').randomBytes(32).toString('hex')"`. Save them in the deployment secret manager and back them up securely. Losing the encryption keys makes connected accounts unreadable. Never place secrets in NEXT_PUBLIC variables. Do not commit .env.

- [Groq](https://console.groq.com/keys) supplies GROQ_API_KEY. Set AI_MODEL to an available model with JSON support. [ElevenLabs](https://elevenlabs.io/app/settings/api-keys) supplies ELEVENLABS_API_KEY. Configure ELEVENLABS_VOICE_ID or agent voice IDs. Only completed reports use narration. POST /api/voice is disabled.
- [Tavily](https://app.tavily.com/) supplies TAVILY_API_KEY. Run Research or choose News watch in Automations and enter a public topic as the brief. The [search endpoint](https://docs.tavily.com/documentation/api-reference/endpoint/search) receives the question or topic. Check linked results before relying on claims.
- [OCR.space](https://ocr.space/ocrapi) supplies OCR_SPACE_KEY. Live image uploads and files named *.scan.pdf are sent to that provider. Obtain data processing approval first. Ordinary PDF, DOCX, TXT, CSV, JSON and XLSX use local extraction. Configure EMBEDDING_BASE_URL, EMBEDDING_MODEL and EMBEDDING_API_KEY for external semantic indexing. Review document permissions before sharing.
- In [Google Cloud](https://console.cloud.google.com/apis/credentials) enable Gmail API, configure consent and create web OAuth credentials. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI=https://YOUR_HOST/api/beta/oauth/callback. Register that exact redirect. Connect Gmail from Integrations, authorize the test mailbox and sync. Review the draft, approve and explicitly send. Check threading and provider receipt in a controlled mailbox.

## Private channels

Sign in as live workspace owner. Enter tokens only in Integrations over HTTPS. Connect, then test. A verification time identifies the last successful identity check. It cannot guarantee write access or webhook subscription. Reconnect with a replacement token for the same account. Disconnect locally and separately revoke provider access and subscriptions when retiring a connection.

1. Set CHANNEL_PUBLIC_URL=https://YOUR_HOST/api/incoming. Create a bot using [BotFather](https://t.me/BotFather) with /newbot. Connect the token, then explicitly [register the webhook](https://core.telegram.org/bots/api#setwebhook). This replaces any existing webhook on that bot. Test with a private text message.
2. Create a [Meta app](https://developers.facebook.com/apps/). Set META_APP_SECRET, a random META_VERIFY_TOKEN and WHATSAPP_GRAPH_VERSION in vNN.N format. Register CHANNEL_PUBLIC_URL with the same verify token, enable messaging events and subscribe the business account or Page. Keep webhook query strings and request bodies out of logs.
3. For [WhatsApp](https://developers.facebook.com/docs/whatsapp/cloud-api/) use the phone number ID and an authorized Cloud API token. For [Messenger](https://developers.facebook.com/docs/messenger-platform/) use a Page ID and Page token. For [Instagram](https://developers.facebook.com/docs/instagram-platform/) use a professional account ID linked to the Page and a compatible Facebook Login token. Obtain required scopes and provider review before external testing.
4. Send a controlled inquiry containing an exact catalog SKU. Check the Inbox, lead, follow-up and approval. Review price, stock and reply window before sending. Provider acceptance is distinct from customer delivery. Check uncertain sends directly before any manual resend.

## Public publishing

Connect public profiles separately. [Facebook](https://developers.facebook.com/docs/pages-api/posts/) uses a Page token and ID. Instagram publishing uses a professional ID and a public HTTPS JPEG URL without query parameters. [X](https://developer.x.com/) needs a user token with read and [post access](https://docs.x.com/x-api/posts/create-post). [LinkedIn](https://developer.linkedin.com/) needs member identity and [post access](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api) and LINKEDIN_VERSION set to a supported YYYYMM. Approve the copy and have an owner schedule it against the verified account ID. The worker requires a provider ID before recording publication. Investigate blocked or unconfirmed jobs in provider history. Ambiguous sends are never automatically repeated.

## Vercel staging runbook

1. Create an isolated preview project and persistent PostgreSQL database. Back up before migrations. On an empty database apply prisma/bootstrap.postgres.sql, upgrade-v02.postgres.sql and upgrade-v03.postgres.sql in order. Existing Phase 1 databases skip applied scripts. Apply phase2.postgres.sql. Apply pgvector.postgres.sql only with the extension and permissions described in the repository. Use a restricted runtime role with schema radmio and DATABASE_URL ending in ?schema=radmio or &schema=radmio. Never run SQLite setup on production.
2. Use the Next.js preset and npm run build. Set server variables above per environment. Keep DEMO_MODE=false for live staging and restrict registration. Set callback URLs to the stable staging hostname. Keep production credentials out of previews.
3. Configure a trusted scheduler to GET /api/cron every minute with Authorization Bearer followed by CRON_SECRET. Verify anonymous requests get 401. Each tick polls one mailbox, schedules due rules and processes bounded work. Monitor queue age, failed/retry/unconfirmed statuses and 5xx responses. Scale worker invocations with load. Browser tabs are unnecessary. No scheduler is provisioned automatically.
4. Configure redacted logs and alerts in hosting before launch. Test restart, backup restore, tenant isolation, webhook replay and token revocation. Roll back application code if needed and leave the additive index in place. Do not promote until live checks pass.

## Verification and security boundaries

Run npm run lint, npx tsc --noEmit, npm run test:postgres and npm run build. For the HTTP suite point both the server and test process at an isolated SQLite DATABASE_URL. Run db:setup before starting the server. Set TEST_URL=http://127.0.0.1:3015, TEST_LOCAL_RC=true and TEST_LOCAL_GMAIL=true in the test process. Run npm test and npm run test:voice. Tests create synthetic workspaces. Use a fresh database to avoid registration throttling.

- Verified locally with synthetic inputs: tenant and role checks, encryption bound to tenant and purpose, invalid Meta signature rejection, duplicate suppression, SKU retrieval, lead/task/approval creation, Gmail contract, concurrent X publication claim with simulated receipt, news source validation, document ACLs, job scheduling and PostgreSQL migration checks in PGlite. Real Groq role responses and ElevenLabs report audio were exercised separately.
- Awaiting credentials and potentially provider approval: live mailbox, messaging, publication, search and OCR. No external messages or posts were issued. PostgreSQL build verification does not establish hosted database connectivity.
- Remaining gaps include embedded Meta onboarding, official brand assets throughout settings, generated image files, engagement analytics, delivery receipts, full agent dependency tracking, general document-to-change proposals, automatic refresh for manual tokens and provider-specific rate-limit handling. The inbox primarily handles text. News watch returns source headlines and links. Review source quality manually.
- No independent penetration test, comprehensive prompt-injection assurance, deployed monitoring, production load test or complete per-provider end-to-end certification. Limit access to trusted testers. Review data retention, provider permissions, usage budgets and authorization on every external action before launch.
