# CEAC Studio testimony event bridge

This candidate receiver is intentionally not deployed. CEAC OS has a separate production database and existing integration framework. The receiver uses the existing integration_service_record_inbound RPC, whose provider event identity is unique per organisation/provider, not direct writes to Work or personnel ratings.

## Staging setup
- Register a ceac_studio_testimony provider (webhook_secret) and a dedicated integration connector in the correct organisation via the existing authorised integration administration workflow. Confirm its identity, enabled/connected state, and admin ownership.
- Configure the receiver's CEAC_TESTIMONY_CONNECTOR_ID, CEAC_TESTIMONY_BRIDGE_SECRET (at least 32 random characters) and CEAC_TESTIMONY_BRIDGE_ENVIRONMENT=staging. Deploy this machine-only receiver with JWT verification disabled at the gateway only, because it verifies a timestamped HMAC signature before accessing the database. Never expose Supabase service keys to Studio.
- Set the matching shared bridge secret on Studio's backend and configure the receiver URL. Pilot with synthetic metadata only. Verify retries deduplicate identical event IDs, incorrect signatures and stale timestamps are rejected, unrelated event types fail, and the CEAC OS Integration Inbound record contains only reference, work event, department, staff actor, and occurrence timestamp.
- Confirm how actual department leads map to existing CEAC OS profile/unit IDs and how managers approve or create Work items. Do not represent an automated receipt as completed employee work, appraisal evidence or time spent. The existing OS notification event constraints only support existing Work/Memo contexts; implement a reviewed work-item link mapping before enabling OS push.
- Production authorization, sender scheduling, and connector setup require approval. No real testimony recordings, names, addresses, media links, health information or witness details cross the bridge.

This branch supplies an authenticated receiver, not a deployed integration.