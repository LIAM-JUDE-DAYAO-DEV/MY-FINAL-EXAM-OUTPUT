# DartZone deployment guide

## Hosting requirements

DartZone is a Node.js application. Static-only hosting such as GitHub Pages cannot run its account, database, order, inventory, or payment backend. Choose a Node.js host that supports:

- Node.js 20 or newer (Node 22 is recommended).
- HTTPS and environment variables/secrets.
- A persistent disk/volume mounted at `/app/data` because SQLite and the session store are saved there.
- A single running application instance while using SQLite. For multiple instances, migrate to PostgreSQL and a shared session store.
- A public HTTPS URL for PayMongo webhooks.

## Deploy with Docker

1. Create a new application from this project repository or upload the project to a host that supports Docker.
2. Build using the included `Dockerfile`.
3. Mount a persistent volume at `/app/data`.
4. Expose port `3000` or configure the host's `PORT` environment variable.
5. Set all required environment variables from `.env.example` in the host dashboard. Do not upload `.env` to GitHub.
6. Set `BASE_URL` to the final HTTPS domain.
7. Set `NODE_ENV=production` and a unique `SESSION_SECRET` of at least 32 characters.
8. Confirm `/api/health` returns `{ "ok": true }` after deployment.

## Create the first administrator

1. Create your customer account at `/account.html` on the deployed site.
2. Open a one-off shell/console for the deployed app.
3. Run `npm run admin:promote -- your-account-email@example.com`.
4. Sign out and sign back in so the new administrator role is loaded into your session.
5. Open `/admin.html`.

Do not expose a public admin-registration option. Do not make the admin account a shared account.

## PayMongo test setup

1. Complete the PayMongo merchant onboarding steps required for your business.
2. Start with a test secret key in the host's secret manager.
3. Set `PAYMONGO_SECRET_KEY` and `PAYMONGO_WEBHOOK_SECRET` server-side only.
4. Register `https://YOUR-DOMAIN/api/webhooks/paymongo` in the PayMongo dashboard for `checkout_session.payment.paid`.
5. Verify test-mode webhook deliveries and signatures. The server validates the PayMongo timestamp-prefixed HMAC signature and rejects stale signatures.
6. Complete a full test checkout and verify the order becomes paid only after the webhook is received.
7. Switch to live credentials only after the business account, payment methods, refund process, shipping, and policies are ready.

PayMongo's current Hosted Checkout documentation recommends the v2 Checkout Sessions endpoint. Its webhook signature uses HMAC-SHA256 over `timestamp.raw_request_body`; the code verifies that format. PayMongo does not send a checkout-session-expired webhook. When an administrator cancels an unpaid order, the server first asks PayMongo to expire the session and only releases reserved stock if expiry is confirmed.

## Important

- Do not commit `.env`, database files, or API secrets.
- Back up `/app/data` securely and regularly.
- Keep payment webhooks reachable and monitor delivery failures.
- Configure a real sender address and SMTP credentials before relying on email notifications.
- Verify every product price, option, stock count, and product description before accepting payments.
- Shipping defaults are sample values: PHP 150 flat, free at PHP 3,000. Confirm these in the host environment variables before launch.
- Add the store's real business identity, contact information, privacy notice, terms, shipping policy, returns/refunds policy, and customer support process before launch.
- Test mobile layouts, account registration, login, logout, order history, inventory updates, payment success, payment cancellation, and low-stock cases on the deployed HTTPS site.

## Additional production checks

- Set `BASE_URL` to the public HTTPS origin of the deployed store. Production startup now rejects non-HTTPS callback origins.
- Keep API responses private and uncached; do not add a CDN rule that overrides `Cache-Control: no-store` for `/api/*`.
- Run `npm run check` after every catalog or code change. This checks JavaScript syntax, product data, and local HTML asset references.
- The admin interface prevents unpaid orders from being marked as processing, shipped, or delivered. Payment status must be confirmed by the signed provider webhook.
