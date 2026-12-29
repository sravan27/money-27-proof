(function () {
  'use strict';

  const currencies = new Set(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR']);
  const sentStatuses = new Set(['paid', 'deposited']);
  const ordinaryTypes = new Set(['charge', 'refund']);
  const payoutAmounts = [
    'Charges', 'Refunds', 'Adjustments', 'Marketplace Sales Tax', 'Advances',
    'Reserved Funds', 'Fees', 'Retried Amount', 'Total',
  ];
  const dayMs = 86400000;

  function parseCsv(text) {
    const rows = [];
    let cells = [];
    let field = '';
    let state = 'start';
    let line = 1;
    let rowLine = 1;
    const source = text.replace(/^\uFEFF/, '');
    const endField = () => {
      cells.push(field);
      field = '';
      state = 'start';
    };
    const endRow = () => {
      if (cells.length || field.length || state !== 'start') {
        endField();
        rows.push({ line: rowLine, cells });
        cells = [];
      }
    };

    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (state === 'quoted') {
        if (ch === '"') {
          if (source[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            state = 'closed';
          }
        } else {
          field += ch;
          if (ch === '\n' || (ch === '\r' && source[i + 1] !== '\n')) line++;
        }
      } else if (ch === ',') {
        endField();
      } else if (ch === '\r' || ch === '\n') {
        endRow();
        if (ch === '\r' && source[i + 1] === '\n') i++;
        rowLine = ++line;
      } else if (state === 'start' && ch === '"') {
        state = 'quoted';
      } else if (state === 'closed' || ch === '"') {
        throw new Error(`line ${line}: unexpected character in CSV field`);
      } else {
        field += ch;
        state = 'plain';
      }
    }
    if (state === 'quoted') throw new Error(`line ${rowLine}: unclosed CSV quote`);
    endRow();
    return rows;
  }

  function readCsv(text, label, required, transform) {
    try {
      const [header, ...rows] = parseCsv(text);
      if (!header) throw new Error('missing header');
      const names = header.cells.map((cell) => cell.trim());
      if (names.some((name) => !name) || new Set(names).size !== names.length) {
        throw new Error('empty or duplicate column name');
      }
      for (const name of required) {
        if (!names.includes(name)) throw new Error(`missing column "${name}"`);
      }
      return rows.map(({ cells, line }) => {
        if (cells.length !== names.length) {
          throw new Error(`line ${line}: expected ${names.length} columns, got ${cells.length}`);
        }
        const row = Object.fromEntries(names.map((name, i) => [name, cells[i].trim()]));
        try {
          return transform(row, line, cells);
        } catch (error) {
          throw new Error(`line ${line}: ${error.message}`);
        }
      });
    } catch (error) {
      throw new Error(`${label} CSV: ${error.message}`);
    }
  }

  function currency(value) {
    if (!currencies.has(value)) throw new Error(`unsupported Currency "${value}"`);
    return value;
  }

  function minor(value, column) {
    const match = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
    if (!match) throw new Error(`invalid ${column} amount "${value}"`);
    const [, sign, whole, fraction = ''] = match;
    const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    return (sign === '-' ? -amount : amount).toString();
  }

  function date(value, column, timestamp = false) {
    const match = (timestamp
      ? /^(\d{4}-\d{2}-\d{2})(?:[T ](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?: ?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d))?)?$/
      : /^(\d{4}-\d{2}-\d{2})$/).exec(value);
    if (!match || !Number.isFinite(Date.parse(match[1])) ||
        new Date(match[1]).toISOString().slice(0, 10) !== match[1]) {
      throw new Error(`invalid ${column} "${value}"`);
    }
    return match[1];
  }

  const key = (...values) => JSON.stringify(values);
  const day = (value) => Date.parse(value) / dayMs;
  const month = (value) => value.slice(0, 7);
  const get = (map, lookup) => map.get(lookup) ?? [];
  const index = (items, getKey) => {
    const map = new Map();
    for (const item of items) {
      const lookup = getKey(item);
      if (!map.has(lookup)) map.set(lookup, []);
      map.get(lookup).push(item);
    }
    return map;
  };

  function readPayouts(text) {
    return readCsv(text, 'Payout', ['Payout Date', 'Status', ...payoutAmounts, 'Currency', 'Bank Reference'],
      (row, line) => {
        const code = currency(row.Currency);
        const amounts = Object.fromEntries(payoutAmounts.map((name) => [name, minor(row[name], name)]));
        const flags = [];
        if (!sentStatuses.has(row.Status.toLowerCase())) flags.push(`Review payout status: ${row.Status || 'blank'}`);
        if (BigInt(amounts.Total) <= 0n) flags.push('Nonpositive payout total: review bank movement');
        if (amounts.Adjustments !== '0') flags.push('Payout adjustments');
        if (amounts['Reserved Funds'] !== '0') flags.push('Payout reserved funds');
        if (amounts['Retried Amount'] !== '0') flags.push('Payout retried amount');
        if (amounts['Marketplace Sales Tax'] !== '0') flags.push('Payout marketplace sales tax: confirm mapping');
        if (amounts.Advances !== '0') flags.push('Payout advances: confirm mapping');
        if (row['Duties and import taxes'] && minor(row['Duties and import taxes'], 'Duties and import taxes') !== '0') flags.push('Payout duties and import taxes: confirm mapping');
        return {
          line, date: date(row['Payout Date'], 'Payout Date'), status: row.Status,
          entity: row['Business Entity ID'] ?? '', currency: code, reference: row['Bank Reference'],
          totalMinor: amounts.Total, amountsMinor: amounts, flags, transactionMatch: 'unmatched',
          bankMatch: 'not-checked', payoutId: null, bankLine: null, bankDate: null,
          transactionMonthBoundary: false, bankMonthBoundary: false,
        };
      });
  }

  function readTransactions(text) {
    const rows = readCsv(text, 'Transaction', [
      'Transaction Date', 'Type', 'Order', 'Payout Status', 'Payout Date',
      'Payout ID', 'Amount', 'Fee', 'Net', 'Currency',
    ], (row, line, cells) => {
      const type = row.Type;
      const status = row['Payout Status'];
      const flags = [];
      if (!sentStatuses.has(status.toLowerCase())) flags.push(`Review transaction payout status: ${status || 'blank'}`);
      if (!ordinaryTypes.has(type.toLowerCase())) flags.push(`Review transaction type: ${type || 'blank'}`);
      const amountMinor = minor(row.Amount, 'Amount');
      const feeMinor = minor(row.Fee, 'Fee');
      const netMinor = minor(row.Net, 'Net');
      const validNet = BigInt(amountMinor) - BigInt(feeMinor) === BigInt(netMinor);
      if (!validNet) flags.push('Transaction Net does not equal Amount minus Fee');
      return {
        signature: key(...cells),
        transaction: {
          line, transactionDate: row['Transaction Date'],
          transactionDay: date(row['Transaction Date'], 'Transaction Date', true),
          payoutDate: row['Payout Date'] ? date(row['Payout Date'], 'Payout Date') : '',
          payoutId: row['Payout ID'], entity: row['Business Entity ID'] ?? '',
          currency: currency(row.Currency), type, order: row.Order, status,
          amountMinor, feeMinor, netMinor, validNet, flags,
        },
      };
    });
    const duplicates = index(rows, (row) => row.signature);
    for (const copies of duplicates.values()) {
      if (copies.length < 2) continue;
      for (const { transaction } of copies) transaction.flags.push('Exact duplicate transaction row (kept)');
    }
    return rows.map((row) => row.transaction);
  }

  function readBank(text) {
    return readCsv(text, 'Bank', ['Date', 'Amount', 'Currency', 'Reference'], (row, line) => {
      const amountMinor = minor(row.Amount, 'Amount');
      return {
        line, date: date(row.Date, 'Date'), amountMinor, currency: currency(row.Currency),
        reference: row.Reference, entity: row.Entity ?? '',
        flags: BigInt(amountMinor) < 0n ? ['Negative bank amount'] : [], payoutLine: null,
      };
    });
  }

  function groupTransactions(transactions) {
    const assigned = transactions.filter((row) => row.payoutId);
    const grouped = index(assigned, (row) => key(row.payoutId, row.entity, row.currency));
    const groups = [];
    for (const rows of grouped.values()) {
      const { payoutId, entity, currency: code } = rows[0];
      const dates = new Set(rows.map((row) => row.payoutDate));
      const payoutDate = dates.size === 1 ? rows[0].payoutDate : '';
      const flags = new Set(rows.flatMap((row) => row.flags));
      if (!payoutDate) flags.add('Missing or inconsistent transaction payout dates');
      groups.push({
        payoutId, entity, currency: code, payoutDate,
        netMinor: rows.reduce((total, row) => total + BigInt(row.netMinor), 0n).toString(),
        transactionLines: rows.map((row) => row.line),
        validNet: rows.every((row) => row.validNet),
        sentStatus: rows.every((row) => sentStatuses.has(row.status.toLowerCase())),
        allOrdinary: rows.every((row) => ordinaryTypes.has(row.type.toLowerCase())),
        chargesMinor: rows.filter((row) => row.type.toLowerCase() === 'charge').reduce((total, row) => total + BigInt(row.amountMinor), 0n).toString(),
        refundsMinor: rows.filter((row) => row.type.toLowerCase() === 'refund').reduce((total, row) => total + BigInt(row.amountMinor), 0n).toString(),
        transactionMonths: [...new Set(rows.map((row) => month(row.transactionDay)))].sort(),
        flags: [...flags], payoutLine: null,
      });
    }
    const byPayoutId = index(groups, (group) => key(group.payoutId, group.entity));
    for (const group of groups) {
      group.singleCurrency = get(byPayoutId, key(group.payoutId, group.entity)).length === 1;
      if (!group.singleCurrency) group.flags.push('Payout ID spans currencies; cannot confirm a unique payout total');
    }
    return groups;
  }

  function matchTransactions(payouts, groups) {
    const payoutContext = (payout) => [payout.date, payout.entity, payout.currency];
    const groupContext = (group) => [group.payoutDate, group.entity, group.currency];
    const validGroups = groups.filter((group) => group.payoutDate);
    const groupsByContext = index(validGroups, (group) => key(...groupContext(group)));
    const groupsByTotal = index(validGroups, (group) => key(...groupContext(group), group.netMinor));
    const payoutsByTotal = index(payouts, (payout) => key(...payoutContext(payout), payout.totalMinor));

    for (const payout of payouts) {
      const context = payoutContext(payout);
      const lookup = key(...context, payout.totalMinor);
      const matches = get(groupsByTotal, lookup);
      if (!matches.length) {
        payout.flags.push(get(groupsByContext, key(...context)).length
          ? 'Transaction net differs from payout total'
          : 'No transaction group for payout date, entity and currency');
        continue;
      }
      if (matches.length !== 1 || get(payoutsByTotal, lookup).length !== 1) {
        payout.transactionMatch = 'ambiguous';
        payout.flags.push('Ambiguous transaction group or payout summary');
        continue;
      }
      const [group] = matches;
      const simple = group.allOrdinary && ['Adjustments', 'Marketplace Sales Tax', 'Advances', 'Reserved Funds', 'Retried Amount'].every((name) => payout.amountsMinor[name] === '0');
      const componentsAgree = !simple || (payout.amountsMinor.Charges === group.chargesMinor && payout.amountsMinor.Refunds === group.refundsMinor);
      if (!componentsAgree) payout.flags.push('Summary Charges or Refunds differ from transaction components; review export conventions');
      const eligible = group.validNet && group.singleCurrency && group.sentStatus && sentStatuses.has(payout.status.toLowerCase()) && componentsAgree;
      payout.transactionMatch = eligible ? 'matched' : 'review';
      payout.payoutId = group.payoutId;
      group.payoutLine = payout.line;
      payout.transactionMonthBoundary = group.transactionMonths.some((value) => value !== month(payout.date));
      payout.flags.push(...group.flags);
    }
    for (const group of groups) {
      if (group.payoutLine === null) group.flags.push('Transaction group has no unique payout summary');
    }
  }

  function matchBank(payouts, bank) {
    const withReference = bank.filter((row) => row.reference);
    const bankByReference = index(withReference, (row) => key(row.currency, row.reference));
    const duplicateBankReferences = new Set();
    for (const rows of bankByReference.values()) {
      if (rows.length < 2) continue;
      const byEntity = index(rows, (row) => row.entity);
      const hasUnscopedRow = byEntity.has('');
      for (const row of rows) {
        if (hasUnscopedRow || get(byEntity, row.entity).length > 1) {
          duplicateBankReferences.add(row);
        }
      }
    }
    const references = new Map();
    const claimedByReference = new Map();
    const links = new Map();

    for (const payout of payouts) {
      const rows = payout.reference
        ? get(bankByReference, key(payout.currency, payout.reference))
          .filter((row) => !row.entity || row.entity === payout.entity)
        : [];
      if (!rows.length) continue;
      references.set(payout, rows);
      for (const row of rows) {
        claimedByReference.set(row, (claimedByReference.get(row) ?? 0) + 1);
      }
    }
    for (const [payout, rows] of references) {
      if (rows.length !== 1 || claimedByReference.get(rows[0]) !== 1 ||
          duplicateBankReferences.has(rows[0])) {
        links.set(payout, { state: 'ambiguous', flag: 'Duplicate or shared bank reference' });
        for (const row of rows) row.flags.push('Duplicate or shared bank reference');
      } else if (rows[0].amountMinor !== payout.totalMinor) {
        links.set(payout, { state: 'unmatched', flag: 'Bank reference exists with a different signed amount' });
      } else {
        const days = day(rows[0].date) - day(payout.date);
        if (BigInt(payout.totalMinor) <= 0n) {
          links.set(payout, { state: 'reference-review', row: rows[0], flag: 'Nonpositive payout with bank reference needs review' });
        } else if (days < 0 || days > 7) {
          links.set(payout, { state: 'reference-review', row: rows[0], flag: 'Bank reference matches but bank date is outside the 0–7 day review window' });
        } else {
          links.set(payout, { state: 'exact-reference', row: rows[0] });
        }
      }
    }

    const bankByDay = index(bank.filter((row) => !claimedByReference.has(row)),
      (row) => key(row.currency, row.amountMinor, day(row.date)));
    const candidates = new Map();
    const candidateClaims = new Map();
    for (const payout of payouts) {
      if (references.has(payout)) continue;
      const payoutDay = day(payout.date);
      const rows = [];
      for (let offset = 0; offset <= 7; offset++) {
        for (const row of get(bankByDay, key(payout.currency, payout.totalMinor, payoutDay + offset))) {
          if (!row.entity || row.entity === payout.entity) rows.push(row);
        }
      }
      candidates.set(payout, rows);
      for (const row of rows) candidateClaims.set(row, (candidateClaims.get(row) ?? 0) + 1);
    }
    for (const [payout, rows] of candidates) {
      if (!rows.length) {
        links.set(payout, { state: 'unmatched', flag: 'No bank row matches the reference or 0–7 day amount window' });
      } else if (rows.length !== 1 || candidateClaims.get(rows[0]) !== 1) {
        links.set(payout, { state: 'ambiguous', flag: 'Ambiguous bank date-window candidates' });
      } else if (duplicateBankReferences.has(rows[0])) {
        links.set(payout, { state: 'ambiguous', flag: 'Date-window candidate has a duplicate bank reference' });
      } else {
        links.set(payout, { state: 'date-candidate', row: rows[0], flag: 'Bank date-window candidate needs confirmation' });
      }
    }

    for (const payout of payouts) {
      if (payout.transactionMatch !== 'matched') {
        const tentative = links.get(payout);
        if (tentative?.row && payout.transactionMatch === 'review') {
          payout.flags.push('Bank candidate exists; payout or transaction evidence needs review');
          payout.bankMatch = tentative.state === 'date-candidate' ? 'candidate-review' : 'reference-review';
          payout.bankLine = tentative.row.line;
          payout.bankDate = tentative.row.date;
        }
        continue;
      }
      const { state, row, flag } = links.get(payout);
      payout.bankMatch = state;
      if (flag) payout.flags.push(flag);
      if (!row) continue;
      row.payoutLine = payout.line;
      payout.bankLine = row.line;
      payout.bankDate = row.date;
      payout.bankMonthBoundary = month(payout.date) !== month(row.date);
      payout.flags.push(...row.flags);
    }
    for (const row of bank) {
      if (duplicateBankReferences.has(row)) row.flags.push('Duplicate or shared bank reference');
      if (row.payoutLine === null) row.flags.push('Bank row has no unique linked payout');
      row.flags = [...new Set(row.flags)];
    }
  }

  function reconcile({ payoutsCsv, transactionsCsv, bankCsv }) {
    const payouts = readPayouts(payoutsCsv);
    const transactions = readTransactions(transactionsCsv);
    const bank = readBank(bankCsv);
    const groups = groupTransactions(transactions);
    matchTransactions(payouts, groups);
    matchBank(payouts, bank);

    const unassigned = transactions.filter((row) => !row.payoutId);
    for (const row of unassigned) row.flags.push('Missing payout ID; transaction kept unassigned');
    const exceptions = [
      ...payouts.filter((row) => row.flags.length).map((row) => ({
        source: 'Payout', label: `CSV line ${row.line} · ${row.date}`,
        detail: `${row.currency} ${formatMinor(row.totalMinor)}`, flags: row.flags,
      })),
      ...groups.filter((group) => group.payoutLine === null).map((group) => ({
        source: 'Transaction group', label: `Payout ID ${group.payoutId}`,
        detail: `${group.currency} ${formatMinor(group.netMinor)} · ${group.entity || 'No entity ID'}`,
        flags: group.flags,
      })),
      ...unassigned.map((row) => ({
        source: 'Transaction', label: `CSV line ${row.line} · ${row.transactionDay}`,
        detail: `${row.currency} ${formatMinor(row.netMinor)} · ${row.type || 'Unspecified type'}`,
        flags: row.flags,
      })),
      ...bank.filter((row) => row.payoutLine === null).map((row) => ({
        source: 'Bank', label: `CSV line ${row.line} · ${row.date}`,
        detail: `${row.currency} ${formatMinor(row.amountMinor)}`, flags: row.flags,
      })),
    ];
    return {
      counts: {
        reviewItems: exceptions.length,
        payoutRows: payouts.length,
        transactionRows: transactions.length,
        bankRows: bank.length,
        linkedGroups: payouts.filter((row) => row.transactionMatch === 'matched').length,
        exactBankReferences: payouts.filter((row) => row.bankMatch === 'exact-reference').length,
        bankDateCandidates: payouts.filter((row) => row.bankMatch === 'date-candidate').length,
        monthBoundaries: payouts.filter((row) => row.transactionMonthBoundary || row.bankMonthBoundary).length,
      },
      exceptions, payouts, groups, transactions, bank,
    };
  }

  function formatMinor(value) {
    const amount = BigInt(value);
    const digits = (amount < 0n ? -amount : amount).toString().padStart(3, '0');
    return `${amount < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
  }

  const api = { formatMinor, parseCsv, reconcile };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.PayoutPreflight = api;
})();
