(function () {
  'use strict';

  // Synthetic exports. Line 2 of the payout file totals USD 110.50 across four transactions.
  const demo = {
    payoutsCsv: `Payout Date,Status,Charges,Refunds,Adjustments,Marketplace Sales Tax,Advances,Reserved Funds,Fees,Retried Amount,Total,Currency,Bank Reference,Business Entity ID,Business Entity Name
2025-01-31,Deposited,150.00,-20.00,-15.00,0,0,0,-4.50,0,110.50,USD,US-0131,US,Northwind US
2025-02-05,Paid,25,0,0,0,0,0,0,0,25,USD,,US,Northwind US
2025-02-05,Paid,25,0,0,0,0,0,0,0,25,USD,,US,Northwind US
2025-02-05,Paid,25,0,0,0,0,0,0,0,25,EUR,EU-0205,US,Northwind US
2025-02-05,Paid,25,0,0,0,0,0,0,0,25,USD,CA-0205,CA,Northwind CA
2025-02-07,Failed,18,0,0,0,0,0,0,18,18,USD,RETRY-18,US,Northwind US
2025-02-09,Paid,20,0,0,0,0,0,0,0,20,USD,,US,Northwind US
2025-02-10,Paid,0,-12,0,0,0,0,0,0,-12,USD,DEBIT-12,US,Northwind US
2025-02-11,Paid,14.01,0,0,0,0,0,0,0,14.01,USD,,US,Northwind US
2025-02-12,Paid,30,0,0,0,0,0,0,0,30,USD,,US,Northwind US
2025-02-15,Paid,42,0,0,0,0,0,0,0,42,USD,,US,Northwind US
`,
    transactionsCsv: `Transaction Date,Type,Order,Payout Status,Payout Date,Payout ID,Amount,Fee,Net,Currency,Presentment Amount,Presentment Currency,Business Entity ID
2025-01-28 11:15:00 +0000,charge,"#1001, online",Deposited,2025-01-31,PO-110,100,3,97,USD,92,EUR,US
2025-01-29,charge,#1002,Deposited,2025-01-31,PO-110,50,1.50,48.50,USD,50,USD,US
2025-01-30,refund,#1003,Deposited,2025-01-31,PO-110,-20,0,-20,USD,-20,USD,US
2025-01-31,adjustment,,Deposited,2025-01-31,PO-110,-15,0,-15,USD,-15,USD,US
2025-02-04,charge,#1004,Paid,2025-02-05,PO-TWIN-A,25,0,25,USD,25,USD,US
2025-02-04,charge,#1005,Paid,2025-02-05,PO-TWIN-B,25,0,25,USD,25,USD,US
2025-01-31,charge,#1006,Paid,2025-02-05,PO-EUR,25,0,25,EUR,27,USD,US
2025-02-04,charge,#1007,Paid,2025-02-05,PO-CA,25,0,25,USD,35,CAD,CA
2025-02-06,charge,#1008,Pending,,,55,0,55,USD,55,USD,US
2025-02-06,retried,,Failed,2025-02-07,PO-RETRY,18,0,18,USD,18,USD,US
2025-02-08,charge,#1009,Paid,2025-02-09,PO-DUPE,10,0,10,USD,10,USD,US
2025-02-08,charge,#1009,Paid,2025-02-09,PO-DUPE,10,0,10,USD,10,USD,US
2025-02-09,refund,#1010,Paid,2025-02-10,PO-DEBIT,-12,0,-12,USD,-12,USD,US
2025-02-10,charge,#1011,Paid,2025-02-11,PO-CENT,14,0,14,USD,14,USD,US
2025-02-11,charge,#1012,Paid,2025-02-12,PO-MULTI-BANK,30,0,30,USD,30,USD,US
2025-02-14,charge,#1013,Paid,2025-02-15,PO-DATE-ONLY,42,0,42,USD,42,USD,US
`,
    bankCsv: `Date,Amount,Currency,Reference,Entity
2025-02-03,110.50,USD,US-0131,US
2025-02-06,25,EUR,EU-0205,US
2025-02-06,25,USD,CA-0205,CA
2025-02-08,18,USD,RETRY-18,US
2025-02-11,20,USD,,US
2025-02-12,-12,USD,DEBIT-12,US
2025-02-13,30,USD,,US
2025-02-14,30,USD,,US
2025-02-22,42,USD,,US
`,
  };

  if (typeof module === 'object' && module.exports) module.exports = demo;
  else globalThis.PayoutPreflightDemo = demo;
})();
