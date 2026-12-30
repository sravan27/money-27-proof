# HubSpot → FileMaker: offline pagination preflight

## Run it

Open **demo.html** directly in a browser (single self-contained file, no network or dependencies). Or run:

- `node test.js` — 48 acceptance checks
- `node cli.js success` — valid 100 + 1 record chain
- `node cli.js limited` — 429 with Retry-After, last confirmed cursor retained
- `node cli.js error` — HTTP 401 cannot be treated as the last page
- `node cli.js drift` — duplicate ID with changed body blocks completion
- `node cli.js incomplete` — no terminal page
- `node cli.js /path/to/synthetic-fixture.json` — only fictional input

`synthetic-success-report.json` and `synthetic-rate-limit-report.json` are generated examples.

## Exact problem

An existing HubSpot/FileMaker 26 operator reported on 23 Dec 2026 that the first 100 contacts fetched successfully, but pagination was unclear. Other replies offered hand-written FileMaker loops; absence of paging after an error is particularly dangerous. On a valid list response, HubSpot returns `results` and, when more results exist, `paging.next.after`. The checker requires the recorded request cursor to match the next cursor. It separates no-paging **success** from no-paging error responses, validates body and status, blocks malformed paging/repeated cursors, refuses conflicting duplicate IDs, and only accepts whole pages before advancing. A 429 pauses, exposes a retry hint if valid, and does not simulate automatic network retry. Record counts on incomplete/blocked runs remain staged only. The v2 checkpoint contains the complete accepted synthetic frame history and last confirmed next cursor. Resume replays the history through the same validation rules, checks that it ends at the checkpoint cursor, and verifies the same endpoint and query on every frame before it can report COMPLETE. It does not trust precomputed staged record counts. Neither the recording nor its metadata is authenticated, tamper-evident, transactional or persisted by the application itself.

Input contains `endpoint`, `query` and `frames` (plus optional v2 checkpoint). `query` must include the captured list request limit (1–100), archived flag, and any other supplied query parameters, but not the cursor. Every frame must repeat the exact endpoint and query parameters. The mock envelope `{endpoint,query,requestAfter,httpStatus,headers,observedAt,body}` is a synthetic *recording wrapper*, not a HubSpot API response shape; the body uses the list response shape. IDs are nonempty opaque strings and property values must be strings or null. Search envelopes containing `total` are rejected; this tool is not a search pagination verifier. The request metadata is an operator assertion; the tool cannot independently establish that it describes captured HTTP requests. The verifier checks only this recorded cursor chain; absence of paging on a valid response cannot prove real-world omissions or snapshot consistency. It does not test an actual account, credentials, API access, live rate limits or FileMaker version 26. It is not a FileMaker plugin or migration service.

## FileMaker 26 handoff guidance (conceptual, untested in FileMaker)

- Obtain the necessary read-only authorization through the organization's approved procedure; never expose or paste secrets, not even in a demo. The operator already retrieved a page; this task concerns pagination and validation, not credentials.
- Use the documented **Insert from URL** step with SSL verification, a fresh text variable for each response, and supported cURL header capture (`--dump-header` targets a FileMaker variable). Use **Set Error Capture** and capture Get(LastError) immediately before another step can clear it. Parse the actual final HTTP status and Retry-After from captured headers; do not infer success from a non-empty response. HTTP 429 is a pause, not a terminal page.
- Confirm body is a JSON object with array `results` and no error envelope. **JSONGetElementType**, **JSONListKeys** and **JSONGetElement** can distinguish key type/presence and enumerate zero-indexed records. Do not use only `IsEmpty(JSONGetElement($json;"paging.next.after"))` as completion; distinguish absent paging from malformed/present paging, and check HTTP response success first.
- Persist each accepted page's full recorded response, endpoint/query identity, source IDs and next opaque cursor together before requesting another page. If the page fails, keep the preceding checkpoint. Treat duplicate IDs, drift, malformed or repeated cursor and errors as review-required. Resume only the same cursor after manual review and any rate-limit delay. Use a stable HubSpot record ID per object type, not the email or company domain, for future upsert identity. This demonstrator makes no upsert calls.
- Contacts and companies require independent cursor chains. Association IDs and custom property names (including the charity registration number) need a separate documented mapping and separate validation of missing/ambiguous links. Neither full association data, merging/archival behavior, incremental watermarking, nor an atomic live export is verified by the demo. Never assume an absent association means no association.

## Primary sources

- Buyer context: https://community.hubspot.com/t/create-oauth-app-for-integration-with-filemaker/164712 (Dec 23 question, no confirmed paid order)
- HubSpot documented current contacts list response/paging shape: https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/get-contacts
- HubSpot companies concepts: https://developers.hubspot.com/docs/api-reference/legacy/crm/objects/companies/guide
- HTTP 429 and Retry-After discussion in HubSpot official developer docs: https://developers.hubspot.com/blog/oauth-token-management-hubspot-integrations (demonstrator recognizes conventional seconds/date string but does not promise this header is always supplied by a live endpoint)
- Claris Insert from URL: https://help.claris.com/en/pro-help/content/insert-from-url.html 
- Claris supported cURL options including dump-header: https://help.claris.com/en/pro-help/content/curl-options.html
- Claris immediate error capture: https://help.claris.com/en/pro-help/content/set-error-capture.html
- Claris JSON functions: https://help.claris.com/en/pro-help/content/jsongetelement.html ; https://help.claris.com/en/pro-help/content/jsongetelementtype.html ; https://help.claris.com/en/pro-help/content/jsonlistkeys.html

No live HubSpot call or Claris runtime execution has been performed; all records, emails, cursors, statuses and headers shown are synthetic. No claim of customer adoption or revenue.

Browser script smoke test: `node browser-smoke.js` evaluates the exact packaged HTML scripts in a minimal DOM substitute (not visual QA). Checks initial success, 429 pause, history-verified simulated checkpoint resume, HTTP error, invalid-input recovery, and that an edited input cannot accidentally use the canned resume fixture. No browser network/API calls are made.
