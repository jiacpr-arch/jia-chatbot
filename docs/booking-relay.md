# Booking relay through the existing Meta callback (disabled)

Audit 2026-11-28: production `jia-chatbot` deploy `dpl_5xj3hZJScEyxDqUNx4eGuCHXWwcF`
uses commit `a984a048b045006c90658972b5b3c76363a1b4e8` from this repository. Project
`prj_1hi6Z66tzCGbgNI6tMNOY1tWMzxC`, team `team_zUY2HlWcnxsi2o2AsT8w1oDj`.
Meta App `1952291385320102` currently points to `/api/messenger` here, not the Learning Hub.

The callback handles two Pages: Jia CPR `115768024942069` and Jia Training Center
`1032110679988495`. Existing Page tokens, App secret, verify token, AI credential and
Supabase credentials exist in production environment settings (only variable names were inspected).
No credential values were retrieved or copied.

Findings:

- The old POST handler declared `FB_APP_SECRET` but did not verify signatures. Relay-enabled
  requests now authenticate the exact raw stream before reading parsed JSON or dispatching.
- In-memory lead state resets on cold start. Course pricing/promotional text is hard-coded.
  The booking system must remain the authority for courses, prices, dates, seats and payments.
- App-level `leadgen` subscription exists, but this callback loops only over `entry.messaging`.
  A separate `/api/leadgen` handler exists. This change preserves that arrangement; it does not
  claim lead forms currently reach `/api/leadgen` or silently activate new lead notifications.
- Read-only database aggregate found three active legacy follow-up records. The old sequence
  includes promotional content tagged `CONFIRMED_EVENT_UPDATE` after 3/7 days. This relay does
  not authorize those sends. Before cutover, audit the three records' Page ownership and old
  token rotations privately. No customer records or queued messages were changed by this audit.

## Routing contract

`MESSENGER_BOOKING_RELAY_ENABLED` is absent/off by default. Existing GET verification and
legacy routing remain on their existing URL. While enabled:

1. Authenticate Meta HMAC SHA-256 against `FB_APP_SECRET` over raw bytes. Reject invalid
   signatures and bodies above 256KB without invoking either bot.
2. Partition CPR messaging from other Pages and `entry.changes`. Only CPR messaging is
   forwarded to `https://class.jiacpr.com/api/messenger/relay`.
3. Sign the minimized envelope with a **new independent** shared relay secret, a 5-minute
   timestamp, and direction `inbound`. Do not re-use a Page token or the Meta App secret.
4. Forward before running legacy processing. Failure returns 503 for retry; never fall back
   to legacy AI on the same CPR message. Hub PostgreSQL deduplication remains authoritative.
5. Cancel legacy follow-ups for the forwarded sender. The cron additionally suppresses records
   whose stored token matches the current CPR Page token while routing is enabled. Other Page
   follow-ups remain unchanged. Old/rotated tokens require the pre-cutover audit above.
6. Other Page entries remain in the legacy handler. Changes/lead forms are excluded from the
   booking envelope; existing dedicated leadgen behavior is unchanged.

`/api/messenger-send` accepts only direction `outbound`, a valid HMAC and fresh timestamp while
routing is enabled. It sends only `RESPONSE` messages to the fixed CPR Page using the existing
`FB_PAGE_ACCESS_TOKEN_JIA_CPR`. It does not return provider bodies or expose the Page token.
The Hub claims each operational delivery and checks the customer interaction window before using
this sender. There is no retry/fallback to another sender on an ambiguous timeout. HMAC freshness
is not an exactly-once queue: do not replay signed outbound requests manually.

## Configuration, only after isolated staging acceptance

In this project's production environment:

- Keep existing `FB_APP_SECRET`, `FB_VERIFY_TOKEN`, and both `FB_PAGE_ACCESS_TOKEN_*` unchanged.
- `MESSENGER_BOOKING_RELAY_URL=https://class.jiacpr.com/api/messenger/relay`
- `MESSENGER_BOOKING_RELAY_SECRET`: new random secret, also configured on Hub and learning-api.
- `MESSENGER_GRAPH_VERSION`: supported reviewed Meta App version.
- `MESSENGER_BOOKING_RELAY_ENABLED=false` until ready.

In Learning Hub Vercel:

- Same `MESSENGER_BOOKING_RELAY_SECRET`.
- `MESSENGER_SEND_RELAY_URL=https://jia-chatbot.vercel.app/api/messenger-send`.
- Existing pilot requires `SUPABASE_SERVICE_ROLE_KEY`, `MESSENGER_SITE_URL`, enabled runtime,
  and the migrated database bot switch. No Meta Page token/App secret copy is needed in relay mode.

In learning-api secrets: same relay secret, outbound URL and Messenger enable flag for operational
payment notifications. Existing Stripe settings and fulfillment remain unchanged.

Keep the current Meta Callback URL, Verify Token, subscriptions and Page assignments unchanged.
Do not enable both direct-Meta and relay receivers for the same Page. Do not enable intake before
migration, retention schedule, supported App permissions/routing, full staging seat/cancel tests,
Stripe test-mode round trips and consent/dedup tests pass. Preview fixture secrets must never be
promoted as production credentials. Rollback by disabling the relay flag and redeploying this
project; this restores legacy routing without changing Meta. Check in-flight/ambiguous sends in
Inbox before any manual response.

Local tests: `npm ci --ignore-scripts && npm test`. Tests use synthetic tokens and no provider
requests. Preview acceptance must verify Vercel raw-body behavior with synthetic signed empty
Page events, and confirm invalid signatures are rejected; never send test events to customers.

## Preview attempt

The production callback was checked with an unsigned GET and returned HTTP 503
`DEPLOYMENT_PAUSED`. Vercel reported the requested preview deployment as `BLOCKED`
with no build events. The project was not unpaused: doing so would reactivate the
old production callback before migration/testing. A branch-scoped preview fixture
App secret was generated for a raw-body test (it is not a real Meta credential);
the branch-scoped relay enable flag was reset to false when the experiment stopped.
Runtime raw-body acceptance therefore remains unverified. Local unit tests and
GitHub CI passed. Do not claim this is a live, end-to-end tested booking bot.
