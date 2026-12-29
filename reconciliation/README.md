# Payout Preflight

A narrow, independent browser-only review of three CSV exports: Shopify Payments payout summary, Shopify Payments transactions, and a normalized bank statement. The objective is to identify exceptions before a bookkeeper decides how to reconcile or post entries. This is **not** a bookkeeping system, a complete period reconciliation, a tax tool, or a journal importer.

## Demo / use

Open `shopify-payout-preflight.html` in a browser. Select **Try sample** for invented records. To check your own data, download the payout and transactions exports in Shopify Admin and prepare a bank CSV with `Date,Amount,Currency,Reference,Entity` (Entity optional; use the business entity ID if the Shopify exports provide it). Keep credits positive and debits negative. Export full, non-overlapping source files and include bank date lookahead for payouts in transit. No credentials, uploads, API calls, or third-party scripts; files remain in memory in the current browser tab. Downloaded JSON contains source references so review/redact before sharing.

## Matching boundaries

- Integer cents (supported two-decimal currencies only); no monetary tolerance or currency conversion.
- Payout summary has no documented Payout ID, so use unique same-date/entity/currency/exact-total groups. Ambiguous matches stay unresolved.
- Payout and transaction statuses, amount minus fee identity, and signed deposit amounts must be consistent. Bank reference/date anomalies and unverifiable date-only matches remain review items. A Shopify sent/deposited status is not evidence of bank receipt.
- Do not infer sales, tax, account classification, gift cards, adjustments, reserves, failed retries or chargebacks. Preserve duplicates and flag rather than delete them. A missing row is not evidence to reverse a transaction.
- No opening or closing balances, external gateways, ledger / QBO / Xero comparison, accounting entries, or complete year-end tax reconciliation. Obtain independent bookkeeper review and use official activity and sales reports to resolve period balances and classifications.
- Actual files and workflow of a live merchant have not been tested. The demo is synthetic.

## Official source schema and guidance

- [Shopify payout and transaction export details](https://help.shopify.com/en/manual/payments/shopify-payments/payouts/view-details)
- [Shopify Payments activity report](https://help.shopify.com/en/manual/payments/shopify-payments/payouts/payouts-activity-report)
- [Shopify payout timing](https://help.shopify.com/en/manual/payments/shopify-payments/payouts/payout-timing)
- [QuickBooks Shopify integration guidance](https://quickbooks.intuit.com/learn-support/en-us/help-article/manage-integrations/connect-shopify-quickbooks-online/L1Xv7ZCFB_US_en_US)
- [Xero Shopify guidance](https://central.xero.com/0/article/Connect-to-Shopify)

Node tests: `node --test reconciliation/engine.test.cjs reconciliation/engine-audit.test.js`.
