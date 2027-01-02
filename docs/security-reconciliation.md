# Security reconciliation operations

This branch does not configure production secrets or run migrations against the production database. The tables and database functions are created on first use by the application.

After review and approval, configure a random `SECURITY_RECONCILE_SECRET` of at least 32 characters in the deployment environment. Schedule an authenticated `POST /api/cron/reconcile` with `Authorization: Bearer <secret>` every minute. The endpoint scans guest payments, recovers interrupted orders, refunds stale creator tool, image, and chat jobs, and checks queued videos. Monitor non-200 responses and the server logs. Do not put this secret in a browser or commit it.

The endpoint is necessary for recovery when no customer has the order page open. A visit to an individual guest order also checks that order. The payment scan processes a bounded number of old EVM blocks and Solana signature pages on each run while inspecting the newest activity first. Backfill can take multiple runs after an extended outage.

Creator approval remains a manual owner review. The owner must independently check identity, age, and consent before selecting the approval attestations. A self-asserted 18+ cookie controls customer access; it is not independent identity or age proof. Integrate a jurisdiction-appropriate verification provider before relying on this as proof of age.

The owner creator-review queue is available at `/owner/creators` to authenticated owners. Guest-to-wallet conversion remains server-side only; a reviewed client flow is needed before it can be used through the site interface.

The prompt safety rules block known high-risk terms and name patterns. They are a first-line filter, not a complete moderation service. Human review and a suitable provider moderation layer are still required for uploaded and generated content before making it public.

Verify on a staging database and test networks before production rollout. The local test suite uses PGlite, and no live blockchain payment or Venice generation is executed by that suite.

## Deployment plan (only after explicit approval)

1. Record the currently deployed commit and take a restorable Neon database backup. Keep the security branch separate from the live branch until the release is approved.
2. On staging, run `npm ci`, `npm run lint`, `npm test`, `npm run build`, then exercise Phantom token sending, guest exact and late payments, refunds, age access, creator approval and a video Range request with staging wallets and media. Confirm the treasury token mints and chain IDs before sending any tokens.
3. Confirm the existing server secrets and storage configuration without copying them into source control. Set a new random `SECURITY_RECONCILE_SECRET` of at least 32 characters. Verify the owner password meets the 16-character minimum. Do not change credit prices or balances.
4. Deploy the approved commit. First-use schema changes create tables, functions and the `chat_one_pending_per_wallet` index. Check application logs for schema errors and test a signed-in chat and an owner creator review before enabling traffic.
5. Schedule an authenticated `POST /api/cron/reconcile` every minute. Verify a successful response and monitor the `failed` array and server logs. A payment-scan failure returns 503 while refund stages still run. Confirm scan cursors advance and unmatched incoming payments appear for owner review.
6. Watch balances, credit ledger entries, payout status, guest order status and generation refunds against the staging expectations. Do not run the owner payment self-test against production as part of deployment verification because it creates temporary balance rows.

## Rollback plan

1. Stop the reconciliation schedule and record the failing commit, relevant logs and affected order IDs. Disable traffic to the failing release if balances or payouts are at risk.
2. Redeploy the previously recorded known-good commit. Restore the previous secret configuration if it changed. Do not reverse completed credits, payouts or guest conversions by hand.
3. If rolling back to code that permits multiple concurrent chat reservations, run this database statement before resuming chat traffic: `DROP INDEX IF EXISTS public.chat_one_pending_per_wallet;`. The index otherwise changes old chat behavior.
4. Leave newly created tables, columns, functions, ledger rows and payment records in place. Dropping them can lose credits or transaction replay protection. Review any failed or `processing` orders and jobs manually against the ledger and chain before changing records.
5. If a database restore is necessary, restore into a separate database first and reconcile every blockchain transfer and payout since the backup. A blind restore can make already redeemed transactions appear unused.
