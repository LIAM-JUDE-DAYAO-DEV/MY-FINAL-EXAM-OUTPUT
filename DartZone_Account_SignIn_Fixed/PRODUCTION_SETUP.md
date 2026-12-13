# Production setup

Read `DEPLOYMENT.md` for the deployment steps and `BUSINESS_LAUNCH_CHECKLIST.md` for owner decisions that must be completed before accepting live orders.

Minimum production environment:

- `NODE_ENV=production`
- `PORT` supplied by the host (or `3000`)
- `BASE_URL` set to the public HTTPS URL
- `SESSION_SECRET` set to a unique random value at least 32 characters long
- `PAYMONGO_SECRET_KEY` and `PAYMONGO_WEBHOOK_SECRET` set as server-side secrets
- `SHIPPING_FLAT_PHP` and `FREE_SHIPPING_THRESHOLD_PHP` set to the actual shipping policy
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `MAIL_FROM` if DartZone will send its own payment-confirmation emails

Mount persistent storage at `/app/data`. The SQLite database and session store are written there. Do not run multiple application instances against this SQLite database; migrate to PostgreSQL and a shared session store before scaling horizontally.

The current PayMongo flow uses Hosted Checkout v2 for session creation and verifies webhook signatures using the timestamp-prefixed raw payload. Subscribe the webhook to `checkout_session.payment.paid`. Do not treat the browser's success redirect as proof of payment.

The shipping defaults in `.env.example` are sample values only. Confirm them before launch. Product catalog data in `data/products.json` must also be checked against real stock and supplier prices.
