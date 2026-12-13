# DartZone project handoff

## Project overview
DartZone is a customer-facing dart equipment storefront with a Node.js/Express backend, SQLite persistence, customer accounts, checkout, order history, admin order management, inventory management, and optional PayMongo Hosted Checkout.

## Run locally
1. Install Node.js 20+ (Node 22 recommended).
2. Run `npm install`.
3. Copy `.env.example` to `.env` and set a random `SESSION_SECRET` (at least 32 characters).
4. Run `npm run check`.
5. Run `npm start` and open `http://localhost:3000`.

Do not use Live Server or open the HTML files with `file://`; the account, checkout, order, and admin features need the Express server.

## Main pages
- `index.html`: storefront and product browsing.
- `product-details.html`: product details and selectable variants.
- `cart.html`: local shopping cart.
- `checkout.html`: authenticated customer checkout.
- `account.html`: registration, sign-in, and order history.
- `admin.html`: administrator order and inventory dashboard.
- `order-success.html`: payment return page; it does not itself confirm payment.

## Backend notes
- `server.js`: Express API, SQLite schema, sessions, CSRF checks, order logic, PayMongo checkout, and webhook processing.
- `data/products.json`: seed catalog. Verify all prices, stock, product claims, and variants before live launch.
- `public/js/store.js`: shared browser API helper and cart helpers.
- `scripts/promote-admin.js`: grants administrator role to an existing registered account.
- `DEPLOYMENT.md`: deployment instructions.
- `BUSINESS_LAUNCH_CHECKLIST.md`: owner decisions and launch checks.

## Admin setup
Register a customer account, then run `npm run admin:promote -- your-email@example.com` from the project folder (or a host shell). Sign out and back in afterward.

## Payment and inventory safety
PayMongo is optional until credentials are supplied. In production, checkout is disabled unless a PayMongo secret key is configured. Payment status is changed only by a verified webhook. Checkout inventory is reserved while payment is pending. An unpaid order with a checkout session can only be cancelled and have stock released after the PayMongo session is confirmed expired. A paid order requires a separate refund process; changing its status is blocked.

## Sample business settings
Shipping defaults are PHP 150 and free shipping at PHP 3,000. These values are examples and must be confirmed by the store owner. The app requires account sign-in before checkout so customers can view their order history.

## Not yet activated
The project cannot create the owner's merchant account, approve payment methods, register a domain, deploy to a hosting account, or invent real shipping/returns/legal policies. The owner must supply credentials and confirm these details. Never put secrets in client-side code or source control.
