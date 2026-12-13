DARTZONE REVIEW UPDATE - 11 DECEMBER 2026

This package contains the reviewed DartZone project and a small automated smoke check.

Changes made in this review:
1. Production startup now rejects an invalid BASE_URL and requires HTTPS for payment callback URLs.
2. API responses are marked no-store so account, order, and admin information is not cached by browsers or intermediaries.
3. Admins can no longer move unpaid orders to processing, shipped, or delivered.
4. Cancelled orders cannot be reopened through the admin status endpoint.
5. A delayed payment webhook cannot mark an order paid after its reservation has been released or the order has been cancelled.
6. Invalid JSON and oversized request bodies now receive clear 400/413 responses instead of a generic server error.
7. Added keyboard focus visibility and reduced-motion support.
8. Added scripts/smoke-check.js to validate the product catalog and local HTML assets. `npm run check` now runs syntax and smoke checks.

Validation completed:
- Node syntax checks passed for server.js and project JavaScript utility scripts.
- Inline JavaScript syntax checks passed for all 9 inline script blocks.
- Smoke check passed for all 9 catalog products and local HTML assets.

Important limitation:
A full live integration test could not be run in this environment because npm dependency installation timed out. Install dependencies with `npm install`, then run `npm run check` and `npm start` on your computer. Before accepting real orders, complete the PayMongo, webhook, email, shipping, returns, privacy, and business-policy setup in the included deployment documents. Do not use sample credentials or the development SESSION_SECRET in production.
