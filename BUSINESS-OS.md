# RADMIO Business OS · development phase 1

Use Node 22.22+, npm ci, an ignored .env based on .env.example, npm run db:setup for local SQLite, npm run build and npm start -- -p 3013. Use a registered owner for live tests. The private demo never calls providers.

## Deployment and security

For Vercel stage a separate PostgreSQL database with schema=radmio. Back up first. Apply bootstrap.postgres.sql only for an empty schema, upgrade-v02.postgres.sql for v0.1 and upgrade-v03.postgres.sql for v0.2, in order. Apply pgvector.postgres.sql before PGVECTOR_ENABLED=true. This phase reuses Job for business records and audio and needs no further schema change. Never deploy the old broad record reader against this database. Use the restricted runtime role, HTTPS, INVITE_ONLY=true after initial setup, DEMO_MODE=false, ENABLE_GTM=false. See BETA.md for Google setup and authenticated cron. Configure GET /api/cron externally with CRON_SECRET. No production deployment was made.

GROQ_API_KEY and ELEVENLABS_API_KEY are platform secrets. Voice narration accepts a completed tenant report ID and a configured agent voice. Playback language does not translate text. Legacy calls require NEXT_PUBLIC_ENABLE_LEGACY_CALLS=true at build and runtime. The MP3 cache lives in tenant-scoped Job rows, accessible to owners and admins. It requires protected database storage and currently has no automatic expiry. Keep test data synthetic.

Use independent random 32-byte hex MAIL_TOKEN_KEY and CONNECTOR_TOKEN_KEY server secrets. Set GOOGLE_CALENDAR_REDIRECT_URI to the app origin plus /api/connectors/calendar/callback. Use WHATSAPP_GRAPH_VERSION and owner-supplied Meta credentials for outgoing Cloud API text only. Confirm customer consent and service window manually. RADMIO_API_URL, RADMIO_WEBHOOK_URL, RADMIO_MCP_URL and RADMIO_MCP_TOOL are operator-controlled. Restrict to trusted destinations. Credentials are encrypted. Key versioning and rotation tooling remain outstanding. Use KNOWLEDGE_HOSTS for allowed website imports and a separate EMBEDDING_API_KEY for semantic search.

## Execution and limits

Command Center uses the existing bounded specialist planner with tenant counts and the most recent 40 completed catalog, order and campaign rows. Model output is advisory. A malformed response fails closed. Communications and Research retain support and receptionist storage IDs. Workflow jobs have leases, chat handoffs are synchronous. Individual durable subtasks, automatic audio schedules and a fully configurable permission engine remain pending.

Owners and admins can import up to 100 products from CSV or JSON arrays using string fields sku,name,price,stock. Preview and approve before use. Quotes keep stock unchanged. Orders use USD cents and a conditional stock write in the same transaction. The business UI shows the latest 500 rows. Employee and invoice notes and social drafts have internal review only. No payroll, accounting, ad spending, external site deployment or public publishing occurs. Website Studio generates editable briefs locally. Research is limited to indexed data. Additional channels, incoming WhatsApp, provider directory and wizards, XLSX, OCR, image generation, live web research and social scheduling remain incomplete.

## Verification

Use a disposable SQLite DATABASE_URL for both server and tests. Set TEST_URL to that server, TEST_LOCAL_GMAIL=true and TEST_LOCAL_RC=true. Run npm test, npm run test:postgres, npm run lint and npx tsc --noEmit. 18 tests passed including controlled provider contracts, tenant isolation, stock, import and duplicate actions. PGlite exercised migrations and vector retrieval. Chrome generated a website prompt and showed no horizontal overflow at 390px. Groq and ElevenLabs returned a real report and MP3 on a synthetic empty workspace after one earlier model validation failure. Other provider contracts do not establish live connectivity. This phase is not cleared for production.
