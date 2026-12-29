# Operating policy

Set DATABASE_URL from a protected server secret store. Use distinct CONNECTOR_TOKEN_KEY and MAIL_TOKEN_KEY values and a separate CRON_SECRET. Keep production credentials out of preview builds. See .env.example and PHASE2.md for provider setup. Do not send real customer records to test providers.

Roles currently remain owner, admin, reviewer and agent. Do not assume an undocumented viewer role is read-only. Owners must control account linking. Invites are single-use. Verify account ownership independently until email verification and MFA are deployed. A new successful sign-in replaces the presented session. Old raw session IDs will fail lookup after upgrade. Expire obsolete rows under a reviewed cleanup plan.

During suspected compromise pause jobs, disable gateway calls, revoke sessions and rotate affected provider grants. Preserve timestamps and affected record IDs without credentials. Do not rotate encryption keys in place without a tested re-encryption procedure. KMS wrapping, privileged role separation across all routes, centralized alerting and external audit retention are release blockers.
