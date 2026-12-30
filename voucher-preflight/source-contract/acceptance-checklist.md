# Native TallyPrime 7 JSON voucher export — acquisition gate (29 Dec 2026)

Decision: **NO-GO for automatic normalization to the revision planner from the published collection sample.** The source sample is not sufficient to distinguish new/altered/cancelled/deleted vouchers securely. No live ERP, integration, writes, account access, or customer data inspected.

## First-party evidence

- [TallyPrime JSON integration, Release 7.0](https://help.tallysolutions.com/tally-prime-integration-using-json-1/), updated May 20 2026, “Export of Voucher”: collection TSPLVoucherColl and linked [request](https://help.tallysolutions.com/wp-content/uploads/2025/11/voucher-collection-payload.docx) / [response](https://help.tallysolutions.com/wp-content/uploads/2025/11/voucher-collection-response.docx). Both DOCX downloads were parsed as JSON from Word document text without alteration; response contains two voucher records (Receipt and Sales). Original public sample not redistributed.
- [Tally synchronization FAQ](https://help.tallysolutions.com/synchronisation-faq-tally/): Alteration ID changes upon alterations/re-acceptance; Creation ID stays stable over alteration. Thus do not conflate identifiers.
- [Tally sync FAQ, company GUID](https://help.tallysolutions.com/tally-prime/synchronise-data/synchronisation-faq-tally/): companies have their own GUID and financial-year split companies have distinct GUIDs. Company selection is a routing concern, not proof of response identity.
- [Tally system events](https://help.tallysolutions.com/actions-events-buttons-keys-in-tdl/): deletion and cancellation are different lifecycle events.
- [Tally TDL FAQ](https://help.tallysolutions.com/tdl-faq/): MasterID identifies a voucher, not a documented revision counter.

## Observed schema versus missing requirements

| Requirement | Public sample evidence | Gate |
| --- | --- | --- |
| Response success and collection | `status` is a string; `data.metadata`, `data.collection[]` | Validate success and explicit collection array; never interpret error/empty/malformed results as a complete snapshot. |
| Voucher identity | `guid` string; `masterid` and `voucherkey` typed objects; metadata `remoteid`, `vchkey`, `vchtype`, `objview` | GUID still requires company scope. Do not parse guessed version data out of composite keys. |
| Revision / AlterID | **Missing recursively**, including metadata | Require explicitly exported and validated AlterID. |
| Deletion / cancellation | `isdeleted` and `isdeletedvchretained` booleans, both false in examples. **No cancellation indicator**, no example lifecycle transitions | Require explicit distinct cancel/delete evidence. Never infer cancellation from false or true deletion markers. |
| Company identity | Request `static_variables` selects `svCurrentCompany`. Response metadata has `is_cmp_dep_type`, `cmp_locus`, `cmp_dep_type`, **no company GUID/name** | Verify stable company GUID and source epoch from authorized read-only capture, not the requested company label or record GUID prefix. |
| Voucher fields | `date` typed Date object using YYYYMMDD; `amount` typed Amount object with signed decimal string; `vouchertypename`, `vouchernumber`, differing `allledgerentries` / `ledgerentries` and `allinventoryentries` arrays | Preserve source signs and exact decimal values; require approved mapping per voucher type. Receipt and sales have opposite amount signs; do not infer ERP invoice totals from source sign alone. |
| Currency and invoice party | **No explicit currency code or party identifier**; bill allocations / ledger names present in some records | Require base and transaction currencies, ledger/customer account mappings and explicit invoice-reference evidence. |
| GST / e-invoice / E-way Bill | **No IRN, acknowledgment, e-way bill or HSN** | Require separately verified authored tax metadata and applicable voucher tax mapping; no tax generation. |
| Export completeness | No paging/cursor/coverage proof or completeness marker | Default partial; only authorize review of absent records after explicit scope, date range, filter, page/record counts and completeness verification. |

## Obtain before an implementation proposal

1. Owner-approved **redacted** offline exports from TallyPrime 7.2 test company: new voucher, same unchanged re-export, changed voucher, cancelled voucher, deleted/retained voucher, backdated edit and duplicate delivery (including same GUID/AlterID payload drift).
2. Record the exact read-only export definition and response shape with stable company GUID, date/filter scope and export boundary/checkpoint. Verify voucher GUID is stable while explicit AlterID moves on edits; document behavior across company split/restore/rewrite rather than assuming monotonic global sequence.
3. Capture separate lifecycle flags/event evidence and validate matching with user-observed test history. Unknown/missing flags block normalization; partial absences are never deletions.
4. Confirm currency, amount format, sign semantics, voucher type, party and master mappings, invoice references, item quantity/unit/rate, ledger and tax allocation and original e-invoice metadata. Check debit/credit and accounting totals with the responsible accountant. No buyer data or access until authorized.
5. First deliver normalized **read-only source evidence** with missing-field reasons, duplicate/replay conflicts, and fixture hashes. No API payload generation or ERP mutations; no allocation or statutory compliance assumptions.

Source fingerprints (SHA-256, for reproducibility; original DOCX files remain isolated):
- payload: `fa006a43d13a3e6460a7723b6e79aa84acf2c318a1140b0763c4bb8a0a20763f`
- response: `70016a0ca80c8e342548b021cd0bee1c3f4e550854f1ea36b69ca98777263c53`
