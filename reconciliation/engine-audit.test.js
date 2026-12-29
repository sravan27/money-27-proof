const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reconcile } = require('./engine');

const PH='Payout Date,Status,Charges,Refunds,Adjustments,Marketplace Sales Tax,Advances,Reserved Funds,Fees,Retried Amount,Total,Currency,Bank Reference\n';
const TH='Transaction Date,Type,Order,Payout Status,Payout Date,Payout ID,Amount,Fee,Net,Currency\n';
const BH='Date,Amount,Currency,Reference\n';
const p=(status='Deposited',charges='100',currency='USD',ref='REF',total='97')=>`2026-12-20,${status},${charges},0,0,0,0,0,-3,0,${total},${currency},${ref}\n`;
const t=(status='Deposited',amount='100',fee='3',net='97',type='charge',currency='USD')=>`2026-12-18 11:26:40 -0400,${type},#1,${status},2026-12-20,P1,${amount},${fee},${net},${currency}\n`;
const b=(date='2026-12-22',amount='97',currency='USD',ref='REF')=>`${date},${amount},${currency},${ref}\n`;
const run=(ps=p(),txs=t(),banks=b())=>reconcile({payoutsCsv:PH+ps,transactionsCsv:TH+txs,bankCsv:BH+banks});
const notConfirmed=r=>assert.equal(r.counts.exactBankReferences,0);
test('valid clean exact match',()=>{const r=run();assert.equal(r.counts.exactBankReferences,1);assert.equal(r.counts.reviewItems,0)});
test('bad net arithmetic retained and flagged, not confirmed',()=>{const r=run(p(),t('Deposited','100','5','97'));notConfirmed(r);assert.match(r.payouts[0].flags.join(' '),/Net does not equal/);assert.equal(r.transactions.length,1)});
test('failed payout cannot be a confirmed bank reference',()=>{const r=run(p('Failed'),t('Failed'));notConfirmed(r);assert.match(r.payouts[0].flags.join(' '),/Failed/)});
test('deposited payout with a failed transaction cannot be confirmed',()=>{const r=run(p(),t('Failed'));notConfirmed(r);assert.match(r.payouts[0].flags.join(' '),/Failed/)});
test('reference alone cannot match a bank transfer from 2 years before',()=>{const r=run(p(),t(),b('2024-12-22'));notConfirmed(r);assert.equal(r.payouts[0].bankMatch,'reference-review')});
test('reference beyond the conservative review date window needs review',()=>{const r=run(p(),t(),b('2027-02-22'));notConfirmed(r);assert.equal(r.payouts[0].bankMatch,'reference-review')});
test('summary charges inconsistent with simple transaction gross requires review',()=>{const r=run(p('Deposited','1'));notConfirmed(r);assert.match(r.payouts[0].flags.join(' '),/Summary Charges or Refunds differ/)});
test('cross-currency payout ID not two clean bank confirmations',()=>{const r=run(p()+p('Deposited','100','EUR','REF2'),t()+t('Deposited','100','3','97','charge','EUR'),b()+b('2026-12-22','97','EUR','REF2'));notConfirmed(r);assert.equal(r.groups.length,2);assert.ok(r.groups.every(g=>g.flags.some(f=>f.includes('spans currencies'))))});
test('unknown types are not silently classified',()=>{const r=run(p(),t('Deposited','100','3','97','unknown-type'));assert.match(r.payouts[0].flags.join(' '),/Review transaction type: unknown-type/)});
test('official special types flag classification even on exact reference evidence',()=>{for(const type of ['refund_failure','chargeback','chargeback won','bill payment','bill refund','marketplace sales tax','fraud protect adjustment','shop_cash_credit']){const r=run(p(),t('Deposited','100','3','97',type));assert.match(r.payouts[0].flags.join(' '),/Review transaction type/)}});
test('duplicate exact rows retained, not silently removed',()=>{const r=run(p('Deposited','200','USD','REF','194'),t()+t(),b('2026-12-22','194'));assert.equal(r.transactions.length,2);assert.match(r.payouts[0].flags.join(' '),/duplicate transaction row/)});
test('existing synthetic demo still has 110.50 payout link; failed payout not exact bank match',()=>{const r=reconcile(require('./fixtures/demo'));assert.equal(r.payouts[0].totalMinor,'11050');assert.equal(r.payouts[0].bankMatch,'exact-reference');assert.notEqual(r.payouts.find(x=>x.status==='Failed').bankMatch,'exact-reference');assert.equal(r.counts.exactBankReferences,3);assert.equal(r.counts.payoutRows,11);assert.equal(r.counts.transactionRows,16)});

test('negative signed payout is review-only even with bank debit reference',()=>{const r=run('2026-12-20,Deposited,0,-12,0,0,0,0,0,0,-12,USD,REF\n',t('Deposited','-12','0','-12','refund'),b('2026-12-22','-12'));notConfirmed(r);assert.equal(r.payouts[0].bankMatch,'reference-review')});
test('zero amount is review-only',()=>{const r=run('2026-12-20,Deposited,0,0,0,0,0,0,0,0,0,USD,REF\n',t('Deposited','0','0','0'),b('2026-12-22','0'));notConfirmed(r);assert.equal(r.payouts[0].bankMatch,'reference-review')});
test('duplicate bank ref with different dates and amounts cannot be exact or date candidate',()=>{const r=run(p(),t(),b()+b('2026-12-23','89'));notConfirmed(r);assert.equal(r.payouts[0].bankMatch,'ambiguous')});
