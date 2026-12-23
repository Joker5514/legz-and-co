# Backend integration contracts (Dec 23, 2026)

Base: PR #10 branch snapshot `b4c7ea7` + Lane C `923a54c` (owner catalog /
settings / publish) + Lane D `c37c4b8` (Square OAuth / import), merged on
`feat/legz-finish-backend-dec23`. Migrations: `0001_owner_simple_catalog`,
`0002_square_connect_import` (Lane D's 0001 renumbered/regenerated, SQL
identical), `0003_backend_integration`. Rebase onto PR #10's final merged
main before landing. Product images coalesce `imageUrl ?? squareImageUrl`
everywhere public/owner products are serialized.

## Money and store settings

- All money is computed on the server in integer cents. Clients never send
  money. Tax (`taxRateBps`, basis points, on item subtotal), shipping fee,
  free-shipping threshold (free at or above), delivery fee/area, pickup
  location/hours, turnaround, policies, contact, sale banner, owner alerts
  and the paid name add-on fee (`personalization.nameAddOnFeeCents`, per
  item) come from owner store settings (`owner.settings.*`). The old
  hard-coded 8% / $10 / free-over-$100 policy is gone.
- Unconfirmed or incomplete settings block checkout with plain-English
  `PRECONDITION_FAILED` blockers. A disabled fulfillment method blocks the
  same way. Publish remains fail-closed until rules are confirmed.
- `owner.storeStatus` (public) now also returns `taxRateBps`,
  `personalization`, `fulfillmentOptions[]` (method/enabled/feeCents +
  pickup location/hours, delivery area, shipping freeThresholdCents),
  `fulfillmentPolicy` (the only fee/tax sentence to display),
  `checkoutReady`, and `checkoutBlockers[]`. Owner alert contacts are
  never exposed publicly.
- `cart.quote({ fulfillmentMethod? })` returns lines (with
  `variantSnapshot` and `personalization`), `totals` (null when blocked),
  `fulfillmentMethod`, `checkoutBlockers[]`, `fulfillmentPolicy` /
  `shippingPolicy`, and `issue`. Totals include `fulfillmentCents`
  (`shippingCents` is a back-compat alias), `taxCents`, `taxRateBps`.
- Orders store a settings snapshot (owner alerts stripped) and
  `fulfillmentDetails`; Square checkout re-prices from that snapshot, so
  later settings edits cannot silently change an existing order's total.

## Checkout, variants, personalization

- `orders.create` input: `fulfillmentMethod: "pickup" | "delivery" |
  "shipping"` (default `"shipping"`), `contactEmail` and/or
  `contactPhone` (at least one, or the account email), address required
  for delivery/shipping only, `items[]` with `productId`, `variantId`,
  `quantity` (1-999), optional `customizationData`, optional
  `personalization: { text?, nameAddOn?, selected? }`.
- If a product has active variants, `variantId` is required (size/color/
  material choice) in both `cart.addItem` and `orders.create`; the chosen
  variant is preserved as `variantSnapshot` on the order item.
- Personalization text is required when customization or the paid name
  add-on is selected (legacy `customizationData.designText` counts).
  Non-customizable products reject personalization. A paid name add-on is
  priced only from `personalization.nameAddOnFeeCents`; if the owner has
  not set it, checkout blocks plainly instead of charging $0.
- Delivery addresses are validated against the owner's delivery area text:
  list cities and/or ZIP codes (e.g. "Mobile and Saraland" or "ZIPs 36602,
  36695"). ZIPs in the text are enforced exactly; otherwise the city/ZIP
  must appear in the area text.
- `orders.create` returns the order row plus `paymentMode`,
  `fulfillmentMethod`, `totals`, and `ownerAlertStatus`
  (`sent | not_configured | failed`). New orders always create an
  owner-visible dashboard notification; email/text alerts send only when
  the owner alert contact and provider (Resend `RESEND_API_KEY` +
  `EMAIL_FROM`, or Twilio `TWILIO_*`) are configured.

## Order tracking

- `orders.track({ orderNumber, contact })` is public and rate-limited.
  `contact` is the checkout email or phone. Wrong contact and missing
  order return the same `NOT_FOUND` message. The response contains
  status/payment labels, a plain-English `timeline[]`, items with variant
  and personalization text, cent totals, turnaround, pickup location/hours
  for pickup orders, and carrier/tracking number when present. It never
  contains addresses or contact details.

## Contact / support

- `support.contact({ name, email?, phone?, message, subject?, category?,
  orderNumber? })` is public and rate-limited. Name plus phone-or-email
  are required. It persists a real `supportTickets` row (owner-visible via
  `support.listAllTickets`, status via `support.updateTicketStatus`) and
  returns `{ ticketNumber, status, alertStatus, message }` where the
  message honestly states whether the owner was alerted or alerts are not
  configured. An order number is linked only when the contact matches that
  order. No database = explicit error, never fake success.
- `support.createTicket / listTickets / getTicket` keep their shapes and
  are backed by the same table.

## Gated / removed fake features

- Marketplace, legacy design, marketing, spinner, referral stats and
  marketplace analytics remain mock-gated (`PRECONDITION_FAILED` in
  production; demo only with `ENABLE_MOCK_DEMO_ROUTES=1` outside
  production). `marketplace.calculateMargin` and `designGeneration.*`
  (real AI generation, honest `status`) stay available.
- Inline `referrals.*` and `loyalty.*` are gated not-configured: no
  owner-configured earning/redemption rules exist, so points/codes are not
  presented as a real program.
- The fake unmounted bundles router was deleted; inline `bundles.*` reads
  real DB rows. The fake support router was replaced with the real one
  above. Admin analytics/summary read real DB aggregates.
