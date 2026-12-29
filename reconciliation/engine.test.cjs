'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { formatMinor, parseCsv, reconcile } = require('./engine.js');
const demo = require('./fixtures/demo.js');

const result = reconcile(demo);
const payout = (id) => result.payouts.find((row) => row.payoutId === id);
const group = (id) => result.groups.find((row) => row.payoutId === id);

test('synthetic exports produce exact counts and USD 110.50 from four net amounts', () => {
  assert.deepEqual(result.counts, {
    reviewItems: 16, payoutRows: 11, transactionRows: 16, bankRows: 9,
    linkedGroups: 7, exactBankReferences: 3, bankDateCandidates: 2, monthBoundaries: 2,
  });
  const rows = result.transactions.filter((row) => row.payoutId === 'PO-110');
  assert.deepEqual(rows.map((row) => row.netMinor), ['9700', '4850', '-2000', '-1500']);
  assert.deepEqual(rows.slice(0, 2).map((row) => [row.amountMinor, row.feeMinor]),
    [['10000', '300'], ['5000', '150']]);
  assert.equal(group('PO-110').netMinor, '11050');
  assert.equal(payout('PO-110').totalMinor, '11050');
  assert.equal(formatMinor('11050'), '110.50');
});

test('exact bank reference across months retains adjustment review', () => {
  const row = payout('PO-110');
  assert.equal(row.date, '2025-01-31');
  assert.equal(row.bankDate, '2025-02-03');
  assert.equal(row.bankMatch, 'exact-reference');
  assert.equal(row.bankMonthBoundary, true);
  assert.equal(row.transactionMonthBoundary, false);
  assert.deepEqual(row.flags, ['Payout adjustments', 'Review transaction type: adjustment']);
  assert.equal(result.bank.find((bank) => bank.line === row.bankLine).reference, 'US-0131');
});

test('same-date identical totals with two summaries and two groups are ambiguous', () => {
  const rows = result.payouts.filter((row) =>
    row.date === '2025-02-05' && row.currency === 'USD' && row.entity === 'US');
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.transactionMatch === 'ambiguous' && row.bankMatch === 'not-checked'));
  assert.equal(group('PO-TWIN-A').payoutLine, null);
  assert.equal(group('PO-TWIN-B').payoutLine, null);
});

function selectRows(csv, ...positions) {
  const [header, ...rows] = csv.trimEnd().split('\n');
  return [header, ...positions.map((position) => rows[position - 1])].join('\n');
}

test('payout-to-group uniqueness is enforced in each direction separately', () => {
  for (const [payoutRows, transactionRows] of [[[2], [5, 6]], [[2, 3], [5]]]) {
    const report = reconcile({
      payoutsCsv: selectRows(demo.payoutsCsv, ...payoutRows),
      transactionsCsv: selectRows(demo.transactionsCsv, ...transactionRows),
      bankCsv: selectRows(demo.bankCsv),
    });
    assert.ok(report.payouts.every((row) => row.transactionMatch === 'ambiguous' && row.payoutId === null));
    assert.ok(report.groups.every((row) => row.payoutLine === null));
  }
});

test('payout currency has priority over presentment and entity IDs keep groups separate', () => {
  assert.equal(payout('PO-EUR').currency, 'EUR');
  assert.equal(payout('PO-EUR').bankMatch, 'exact-reference');
  assert.equal(payout('PO-EUR').transactionMonthBoundary, true);
  assert.deepEqual(group('PO-EUR').transactionMonths, ['2025-01']);
  assert.equal(payout('PO-CA').currency, 'USD');
  assert.equal(payout('PO-CA').entity, 'CA');
  assert.equal(payout('PO-CA').bankMatch, 'exact-reference');
  assert.equal(result.bank.find((row) => row.line === payout('PO-CA').bankLine).entity, 'CA');
  const mismatch = reconcile({
    ...demo,
    bankCsv: demo.bankCsv.replace('CA-0205,CA', 'CA-0205,US'),
  });
  assert.equal(mismatch.payouts.find((row) => row.payoutId === 'PO-CA').bankMatch, 'unmatched');
});

test('pending blank ID stays unassigned, and failed/retried or reserved items need review', () => {
  const pending = result.transactions.find((row) => row.order === '#1008');
  assert.equal(pending.payoutId, '');
  assert.equal(pending.payoutDate, '');
  assert.deepEqual(pending.flags, [
    'Review transaction payout status: Pending', 'Missing payout ID; transaction kept unassigned',
  ]);
  assert.ok(!result.groups.some((row) => row.transactionLines.includes(pending.line)));
  assert.equal(payout('PO-RETRY').bankMatch, 'reference-review');
  assert.equal(payout('PO-RETRY').transactionMatch, 'review');
  assert.deepEqual(payout('PO-RETRY').flags, [
    'Review payout status: Failed', 'Payout retried amount',
    'Review transaction payout status: Failed', 'Review transaction type: retried',
    'Bank candidate exists; payout or transaction evidence needs review',
  ]);
  const reserved = reconcile({
    ...demo,
    payoutsCsv: demo.payoutsCsv.replace('Paid,20,0,0,0,0,0,0,0,20', 'Paid,20,0,0,0,0,2,0,0,20'),
  });
  assert.ok(reserved.payouts.find((row) => row.payoutId === 'PO-DUPE').flags.includes('Payout reserved funds'));
});

test('exact duplicate transactions stay in the group and both rows are flagged', () => {
  const rows = result.transactions.filter((row) => row.payoutId === 'PO-DUPE');
  assert.deepEqual(rows.map((row) => row.line), [12, 13]);
  assert.equal(group('PO-DUPE').netMinor, '2000');
  assert.ok(rows.every((row) => row.flags.includes('Exact duplicate transaction row (kept)')));
  assert.ok(payout('PO-DUPE').flags.includes('Exact duplicate transaction row (kept)'));
});

test('a matching signed negative bank amount and payout both remain review items', () => {
  const debit = payout('PO-DEBIT');
  assert.equal(debit.bankMatch, 'reference-review');
  assert.equal(debit.totalMinor, '-1200');
  assert.deepEqual(debit.flags, ['Nonpositive payout total: review bank movement', 'Nonpositive payout with bank reference needs review', 'Negative bank amount']);
  const wrongSign = reconcile({ ...demo, bankCsv: demo.bankCsv.replace(',-12,USD', ',12,USD') });
  const mismatch = wrongSign.payouts.find((row) => row.payoutId === 'PO-DEBIT');
  assert.equal(mismatch.bankMatch, 'unmatched');
  assert.ok(mismatch.flags.includes('Bank reference exists with a different signed amount'));
});

test('one cent prevents transaction or bank matching', () => {
  const cents = result.payouts.find((row) => row.totalMinor === '1401');
  assert.equal(group('PO-CENT').netMinor, '1400');
  assert.equal(cents.transactionMatch, 'unmatched');
  assert.equal(cents.bankMatch, 'not-checked');
  assert.deepEqual(cents.flags, ['Transaction net differs from payout total']);
  const mismatch = reconcile({ ...demo, bankCsv: demo.bankCsv.replace(',110.50,USD', ',110.51,USD') });
  assert.equal(mismatch.payouts[0].bankMatch, 'unmatched');
});

test('multiple same-amount bank candidates and a bank row shared by two payouts stay unresolved', () => {
  assert.equal(payout('PO-MULTI-BANK').bankMatch, 'ambiguous');
  assert.equal(payout('PO-MULTI-BANK').bankLine, null);
  assert.equal(payout('PO-DATE-ONLY').bankMatch, 'date-candidate');
  assert.equal(payout('PO-DATE-ONLY').bankDate, '2025-02-22');
  const report = reconcile({
    ...demo,
    payoutsCsv: demo.payoutsCsv.replace('2025-02-12,Paid,30', '2025-02-16,Paid,42')
      .replace(',30,USD,,US,Northwind US', ',42,USD,,US,Northwind US'),
    transactionsCsv: demo.transactionsCsv.replace('2025-02-12,PO-MULTI-BANK,30,0,30', '2025-02-16,PO-MULTI-BANK,42,0,42'),
  });
  assert.ok(report.payouts.filter((row) => row.totalMinor === '4200')
    .every((row) => row.bankMatch === 'ambiguous' && row.bankLine === null));
  const linkedLines = result.payouts.map((row) => row.bankLine).filter((line) => line !== null);
  assert.equal(new Set(linkedLines).size, linkedLines.length);
});

test('bank date window excludes dates before payout and eight days after', () => {
  for (const date of ['2025-02-14', '2025-02-23']) {
    const report = reconcile({ ...demo, bankCsv: demo.bankCsv.replace('2025-02-22,42', `${date},42`) });
    assert.equal(report.payouts.find((row) => row.payoutId === 'PO-DATE-ONLY').bankMatch, 'unmatched');
  }
  const report = reconcile({ ...demo, bankCsv: demo.bankCsv.replace('2025-02-22,42', '2025-02-15,42') });
  assert.equal(report.payouts.find((row) => row.payoutId === 'PO-DATE-ONLY').bankMatch, 'date-candidate');
});

test('duplicate references remain unresolved even if only one row has the exact amount', () => {
  const report = reconcile({ ...demo, bankCsv: demo.bankCsv + '2025-02-04,99,USD,US-0131,US\n' });
  assert.equal(report.payouts[0].bankMatch, 'ambiguous');
  assert.equal(report.payouts[0].bankLine, null);
  assert.ok(report.bank.filter((row) => row.reference === 'US-0131')
    .every((row) => row.flags.includes('Duplicate or shared bank reference')));
});

test('exact reference takes precedence over date-window claims and can only link once', () => {
  const extraPayout = '2025-01-30,Paid,110.50,0,0,0,0,0,0,0,110.50,USD,,US,Northwind US\n';
  const extraTransaction = '2025-01-29,charge,#2000,Paid,2025-01-30,PO-EXTRA,110.50,0,110.50,USD,110.50,USD,US\n';
  const input = {
    ...demo, payoutsCsv: demo.payoutsCsv + extraPayout,
    transactionsCsv: demo.transactionsCsv + extraTransaction,
  };
  const report = reconcile(input);
  assert.equal(report.payouts[0].bankMatch, 'exact-reference');
  assert.equal(report.payouts.at(-1).bankMatch, 'unmatched');
  const sharedReference = reconcile({ ...input, payoutsCsv: demo.payoutsCsv +
    extraPayout.replace('USD,,US', 'USD,US-0131,US') });
  assert.equal(sharedReference.payouts[0].bankMatch, 'ambiguous');
  assert.equal(sharedReference.payouts.at(-1).bankMatch, 'ambiguous');
});

test('CSV handles BOM, delimiters, quotes, embedded CRLF and trailing empty fields', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b,c\r\n"x,y","She said ""yes""\r\nnext",\r\nlast,row,'),
    [{ line: 1, cells: ['a', 'b', 'c'] },
      { line: 2, cells: ['x,y', 'She said "yes"\r\nnext', ''] },
      { line: 4, cells: ['last', 'row', ''] }]);
  assert.throws(() => parseCsv('a\n"broken'), /line 2: unclosed CSV quote/);
  assert.throws(() => parseCsv('a\n"a"bad'), /line 2: unexpected character/);
  assert.throws(() => reconcile({ ...demo, bankCsv: 'Date,Amount,Currency,Reference\n2025-02-03,2,USD' }),
    /Bank CSV: line 2: expected 4 columns, got 3/);
});

test('unsupported currency, malformed dates and invalid amounts fail the entire run', () => {
  assert.throws(() => reconcile({ ...demo, bankCsv: demo.bankCsv.replace('USD', 'JPY') }),
    /Bank CSV: line 2: unsupported Currency "JPY"/);
  assert.throws(() => reconcile({ ...demo, bankCsv: demo.bankCsv.replace('2025-02-03', '2025-02-30') }),
    /invalid Date/);
  for (const value of ['110.501', '1e2', '', 'NaN', '$110.50', '"1,110.50"']) {
    assert.throws(() => reconcile({ ...demo, bankCsv: demo.bankCsv.replace('110.50', value) }),
      /Bank CSV: line 2: invalid Amount/);
  }
  const report = reconcile({ ...demo, bankCsv: demo.bankCsv.replace('110.50', '9007199254740993.01') });
  assert.equal(report.bank[0].amountMinor, '900719925474099301');
  assert.equal(formatMinor(report.bank[0].amountMinor), '9007199254740993.01');
});

test('browser page renders untrusted HTML as literal text, clears on errors and downloads JSON', async () => {
  const page = readFileSync(resolve(__dirname, '../shopify-payout-preflight.html'), 'utf8');
  const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  const elements = new Map();
  let downloaded;
  let blob;
  class Element {
    children = [];
    listeners = new Map();
    files = [];
    textContent = '';
    constructor(tag) { this.tag = tag; }
    set innerHTML(value) { assert.fail(`Unsafe HTML assignment: ${value}`); }
    set outerHTML(value) { assert.fail(`Unsafe HTML assignment: ${value}`); }
    append(node) { this.children.push(node); }
    replaceChildren() { this.children = []; }
    addEventListener(name, handler) { this.listeners.set(name, handler); }
    removeAttribute() {}
    setAttribute() {}
    click() { downloaded = this.download; }
  }
  const document = {
    getElementById: (id) => elements.get(id),
    createElement(tag) {
      assert.ok(!['img', 'script', 'svg'].includes(tag));
      return new Element(tag);
    },
  };
  for (const [, id] of page.matchAll(/ id="([^"]+)"/g)) elements.set(id, new Element('initial'));
  elements.get('report').hidden = true;
  vm.runInNewContext(script, {
    document, PayoutPreflight: require('./engine.js'), PayoutPreflightDemo: demo, TextDecoder, Blob,
    URL: {
      createObjectURL(value) { blob = value; return 'blob:test'; },
      revokeObjectURL() {},
    },
    setTimeout(callback) { callback(); },
  });
  const fire = (id, name = 'click') => elements.get(id).listeners.get(name)();
  assert.equal(elements.get('report').hidden, true);
  fire('demo');
  assert.equal(elements.get('report').hidden, false);
  assert.match(elements.get('report-source').textContent, /^Synthetic sample/);

  const payload = '<img src=x onerror=alert(1)>';
  const file = (text) => ({
    name: 'test.csv',
    async arrayBuffer() { return new TextEncoder().encode(text).buffer; },
  });
  elements.get('payout-file').files = [file(demo.payoutsCsv.replace('Deposited', payload))];
  elements.get('transaction-file').files = [file(demo.transactionsCsv)];
  elements.get('bank-file').files = [file(demo.bankCsv)];
  fire('payout-file', 'change');
  assert.equal(elements.get('report').hidden, true);
  await fire('run');
  assert.equal(elements.get('report').hidden, false);
  assert.equal(elements.get('timeline').children[0].children[2].textContent, payload);
  assert.ok(elements.get('exceptions').children[0].children[2].textContent.includes(payload));
  fire('download');
  assert.equal(downloaded, 'payout-preflight-report.json');
  assert.equal(blob.type, 'application/json');
  assert.equal(JSON.parse(await blob.text()).payouts[0].status, payload);

  elements.get('bank-file').files = [file('Date,Amount,Currency,Reference\n2025-02-03,,USD,X')];
  await fire('run');
  assert.equal(elements.get('report').hidden, true);
  assert.equal(elements.get('timeline').children.length, 0);
  assert.match(elements.get('status').textContent, /Bank CSV: line 2: invalid Amount/);
  fire('clear');
  assert.equal(elements.get('status').textContent, 'Files and results cleared.');
});
