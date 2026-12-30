# Tally collection evidence screen

Run `node --test screen.test.js` and `node screen.js synthetic-collection.json`.

The command emits **BLOCK_NORMALIZATION** and exits 2 for every valid JSON input, because the documented public collection example cannot establish a production revision contract. Malformed JSON or file access errors exit 1. This is an offline schema qualification tool, not a normalizer, adapter, Tally client, accounting tool or ERP API generator.

It checks only observed native collection shape (documented successful status, nested collection, typed date/amount fields, source GUID, lifecycle markers, and ledger/inventory arrays), flags duplicate identities and missing/unverified required evidence, and returns row indexes rather than raw voucher values. Candidate revision, cancellation or currency keys are reported as unverified, not recognized native TallyPrime 7.2 fields. All examples in `fixtures.js`, `synthetic-collection.json`, and `synthetic-findings.json` are invented. The authoritative source URLs, precise observed-versus-absent fields, and required acquisition checklist are in `acceptance-checklist.md`.

Do not publish or distribute the two original public DOCX files; they were only inspected to qualify feasibility. Before a real adapter is developed, obtain an authorized, redacted 7.2 export that satisfies the acquisition checklist. No live ERP access, network integration, customer records, or posting has occurred.
