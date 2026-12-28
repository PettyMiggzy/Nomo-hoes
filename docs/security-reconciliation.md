# Security reconciliation operations

This branch does not configure production secrets or run migrations against the production database. The tables and database functions are created on first use by the application.

After review and approval, configure a random `SECURITY_RECONCILE_SECRET` of at least 32 characters in the deployment environment. Schedule an authenticated `POST /api/cron/reconcile` with `Authorization: Bearer <secret>` every minute. The endpoint scans guest payments, recovers interrupted orders, refunds stale creator tool, image, and chat jobs, and checks queued videos. Monitor non-200 responses and the server logs. Do not put this secret in a browser or commit it.

The endpoint is necessary for recovery when no customer has the order page open. A visit to an individual guest order also checks that order. The payment scan processes a bounded number of old EVM blocks and Solana signature pages on each run while inspecting the newest activity first. Backfill can take multiple runs after an extended outage.

Creator approval remains a manual owner review. The owner must independently check identity, age, and consent before selecting the approval attestations. A self-asserted 18+ cookie controls customer access; it is not independent identity or age proof. Integrate a jurisdiction-appropriate verification provider before relying on this as proof of age.

The owner creator-review and guest-to-wallet conversion endpoints are server-side only on this branch. Existing screens were kept unchanged as requested. A reviewed client flow is needed before either can be used through the site interface.

The prompt safety rules block known high-risk terms and name patterns. They are a first-line filter, not a complete moderation service. Human review and a suitable provider moderation layer are still required for uploaded and generated content before making it public.

Verify on a staging database and test networks before production rollout. The local test suite uses PGlite, and no live blockchain payment or Venice generation is executed by that suite.
