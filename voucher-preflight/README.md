# Tally → ERPNext offline revision preflight

A **synthetic-only, read-only** demonstrator. Open `demo.html` directly in a browser; no server, dependency installation or data upload is needed. Run `node test.js` for acceptance checks. `synthetic-partial-input.json` is the example input; the two review JSON files are generated output.

## What it actually does

The normalized fixture compares vouchers by stable GUID and integer AlterID, fingerprints payloads for replay/no-op detection, rejects conflicting versions and bad totals, and identifies draft-create/update proposals. It flags changed submitted records, explicit cancellations and complete-snapshot missing vouchers for human review only. Partial snapshots cannot establish deletion. Credit/receipt dependencies are checked against a consistent, canonical signature of a submitted prior sale belonging to the same party; proposed drafts are NOT treated as posted. Every receipt/credit with a valid dependency is held as REVIEW_ALLOCATION, with no draft mapping, because outstanding balances, prior refunds and cumulative allocations are not verified. Supplier payments are held for review because Purchase Invoice/account mapping is not modeled. Taxes and IRN/e-way-bill metadata are fictional and only carried for review. An integer-paise total check ensures the synthetic invoice item+tax arithmetic agrees; it says nothing about tax correctness or statutory compliance.

Input is deliberately an invented normalized fixture, NOT Tally JSON/XML wire format or a live ERP payload. Prior state includes a canonical signature of the previously recorded normalized voucher. Every prior signature must be canonical, valid and consistent with GUID, AlterID, type, party, currency and source status; it is a normalized serialization, not an authenticated signature. Missing/invalid or contradictory prior state fails closed even in partial snapshots; shared ERP document names are blocked. Same-version drift is blocked. Synthetic INR only; omitted currency assumes INR. A real deployment would need authenticated, authorized read-only exports, a tested extraction adapter and schema mapping, a reconciliation against actual ledgers, tenant-specific masters/accounts/currency, India Compliance validation, permissions and human approvals. Do not run a real migration using this demo. No changes are made to ledger or source files; no network calls, API auth, accounting advice, monetary transfers, submit, cancel or amendment actions.

## Public context and official references

- Buyer discussion: https://discuss.frappe.io/t/live-sync-from-tallyprime-7-2-to-erpnext-v15-frappe-cloud-no-bench-access-best-approach/166183 (December 3–4, 2026 buyer; no confirmed purchase). Requirements include no bench/dashboard access, local Tally server, near-live vouchers copied into ERPNext v15, Tally-generated tax metadata not regenerated, GUID/AlterID reconciliation. This demonstrator addresses only the non-mutating planning layer.
- Tally native JSON capability from 7.0: https://help.tallysolutions.com/tally-prime-integration-using-json-1/
- Tally local HTTP integration overview: https://help.tallysolutions.com/pre-requisites-for-integrations/
- Frappe REST API: https://docs.frappe.io/framework/user/en/guides/integration/rest_api
- ERPNext v15 source DocTypes: https://github.com/frappe/erpnext/blob/version-15/erpnext/accounts/doctype/sales_invoice/sales_invoice.json ; https://github.com/frappe/erpnext/blob/version-15/erpnext/accounts/doctype/payment_entry/payment_entry.json ; https://github.com/frappe/erpnext/blob/version-15/erpnext/accounts/doctype/journal_entry/journal_entry.json
- Payment references, credit notes and already-generated invoice handling: https://docs.frappe.io/erpnext/payment-entry ; https://docs.frappe.io/erpnext/credit-note ; https://docs.frappe.io/erpnext/e-invoice-failed-or-cancel

The above sources inform a possible future adapter. They do not imply that this synthetic demonstrator interoperates with those systems, or that an actual buyer has accepted it.

## Verification boundary

Node tests cover 38 scenarios including duplicate observations, version conflict, stale revisions, missing prior signature, cancellation review, complete/partial snapshot handling, invalid totals, invoice dependencies, and deterministic output on reordered inputs. Browser file embeds the same planner and fixture, using text-only DOM rendering. No live ERP system was accessed.

Browser script smoke: `node browser-smoke.js` evaluates the actual single-file script with a minimal DOM substitute, checks initial render, complete/partial switching, parse-error fail-closed behavior and recovery. This is not visual QA in a real browser.
