# DartZone business launch checklist

Complete these items before accepting live customer orders.

## Store owner decisions
- [ ] Confirm the legal/business name and the public store name.
- [ ] Confirm customer support email and phone number.
- [ ] Verify every product title, photo, description, variant, price, and physical stock count.
- [ ] Confirm delivery coverage, courier, shipping fees, free-shipping threshold, and delivery estimates.
- [ ] Write and review the privacy notice, terms of sale, shipping policy, and returns/refunds policy.
- [ ] Decide how cancellations, damaged items, returns, and refunds are handled.

## Accounts and services
- [ ] Register/complete the merchant account with the payment provider.
- [ ] Confirm which payment methods are enabled for the merchant account.
- [ ] Obtain test credentials and configure them as server-side secrets.
- [ ] Obtain a domain and configure DNS/HTTPS.
- [ ] Choose Node hosting with persistent storage for `/app/data`.
- [ ] Configure a business email sender and test delivery.

## Technical verification
- [ ] Create the first admin account and promote it using the CLI command.
- [ ] Test account creation, login, logout, and order history.
- [ ] Test checkout with multiple products and variants.
- [ ] Test out-of-stock and quantity-limit behavior.
- [ ] Test stock reservation, payment success webhook, and cancellation/expiry flow.
- [ ] Confirm paid orders cannot be accidentally cancelled without a refund process.
- [ ] Test admin order status and stock changes.
- [ ] Back up the database and verify restore steps.
- [ ] Test the deployed site on phones, tablets, and desktop browsers.
- [ ] Complete provider test-mode transactions before enabling live mode.

## Current sample configuration
The code currently uses a flat shipping fee of PHP 150 and free shipping for orders of PHP 3,000 or more. These are not confirmed business policies. Set `SHIPPING_FLAT_PHP` and `FREE_SHIPPING_THRESHOLD_PHP` to the actual values before launch.
