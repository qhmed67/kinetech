# Course orders and the Telegram bot

Course orders are booking requests, not enrollments. Students pick a priced
course, submit their name and WhatsApp number, and receive a printable ticket
with a `KT-` code. The team confirms the schedule and payment on WhatsApp, then
changes the order status. An admin still grants course access separately; the
order flow never writes to `enrollments`.

## Flow

1. `#/checkout/<course-slug>` requires a signed-in, non-banned student and a
   course with a positive server price.
2. `POST /api/orders` (`action: "create"`) owns the price, course snapshot,
   status, and code. The browser supplies only the course slug, name, WhatsApp
   number, optional note, and an idempotency UUID.
3. A new order starts as `new` and is sent to the configured Telegram chat.
   Telegram failure is reported in the response but never rolls back the order.
4. The student sees `#/orders` and `#/orders/<code>`. RLS shows only their own
   rows, and the list query additionally filters by the session user id.
5. Staff change status in `#/admin/orders` or from the Telegram card. Both call
   the same SQL function, so the transition matrix has one owner. Each success
   gives the staff member a click-to-chat WhatsApp message for the customer.

## Status matrix

```
new       -> contacted | confirmed | paid | cancelled
contacted -> confirmed | paid | cancelled
confirmed -> paid | cancelled
paid      -> completed | cancelled
completed -> (terminal)
cancelled -> (terminal)
```

`paid` does not grant access and `completed` does not grant access. Only the
existing admin enrollment action does.

## Files

- `supabase/migrations/20261202_course_orders.sql` — tables, RLS, transition
  function, rate-limit function.
- `supabase/migrations/20261203_course_orders_grants.sql` — executes the two
  order functions as the service role only (a function is PUBLIC by default).
- `apps/web/api/orders.ts` — create/status actions and the Telegram webhook.
  The webhook is the same route, selected by Telegram's
  `X-Telegram-Bot-Api-Secret-Token` header. This keeps the deployment at the
  Hobby plan's 12-function limit; `api/_config.ts` is a test-only module and
  is not a route.
- `apps/web/src/lib/orders.ts` — shared presentation and WhatsApp messages.
- `apps/web/src/lib/db/ordersDb.ts` — client reads and API calls.
- `apps/web/src/pages/Checkout.tsx`, `Orders.tsx`, `OrderTicketPage.tsx` —
  student flow.
- `apps/web/src/admin/OrdersManager.tsx` — staff queue, timeline, CSV export.

## Environment

Server-only: `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`,
`TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_ACCESS_PASSWORD`, optional
`TELEGRAM_STAFF_IDS` (comma-separated numeric Telegram ids) and
`PUBLIC_SITE_URL` (defaults to the production site).

`TELEGRAM_ACCESS_PASSWORD` gates first-time staff registration in a private
chat. It is a temporary test credential until the owner replaces it; use a
long random value for real staff. `TELEGRAM_WEBHOOK_SECRET` must be the same
value passed to Telegram's `setWebhook` `secret_token`.

## Telegram setup

1. Apply both migrations in the Supabase SQL editor.
2. Add the environment variables in Vercel and redeploy.
3. Register the webhook (keep the token out of shell history):

```bash
curl -sS -X POST "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -H 'Content-Type: application/json' \
  -d "{\"url\":\"$PUBLIC_SITE_URL/api/orders\",\"secret_token\":\"$TELEGRAM_WEBHOOK_SECRET\"}"
```

4. Send the bot a private message with the staff password, then `/orders`.
5. Add the bot to the staff chat used as `TELEGRAM_CHAT_ID`; group ids are
   negative. The webhook ignores messages from non-private chats, but card
   callbacks from the staff group are accepted after the staff check.

## Verification

Unit tests cover WhatsApp normalization, prices, dates, status transitions,
messages, and CSV escaping. Playwright covers the signed-out guards. The admin
UI was exercised against intercepted Supabase and `/api/orders` responses; a
live database/Telegram run still needs the owner's project because the repo has
no local Supabase environment.
