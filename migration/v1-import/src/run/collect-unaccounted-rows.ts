import type { Refusal, TableAccount } from '../extension/types.ts';
import type { TableEntry } from '../source/collect-table-inventory.ts';

export interface GivenAccount {
  readonly importer: string;
  readonly table: string;
  readonly account: TableAccount;
}

// Reconciles each claimed table's source rows with what the importers say became of them, summed
// when several share a table: every row imported, skipped, pending or unrepresentable, or the
// claiming importer's reason for a table v2 rebuilds. History reconciles its tables record by record.
export function collectUnaccountedRows(
  tables: readonly TableEntry[],
  importers: readonly string[],
  given: readonly GivenAccount[],
): Refusal[] {
  const refusals: Refusal[] = [];

  for (const entry of given) {
    if (!tables.some((table) => table.table === entry.table) && isEmptyAccount(entry.account)) {
      continue;
    }

    const claimed = tables.find(
      (table) => table.table === entry.table && table.importer !== undefined,
    );

    const refusal = pickAccountRefusal(entry, claimed?.importer, importers);

    if (refusal !== null) {
      refusals.push(refusal);
    }
  }

  for (const table of tables) {
    if (table.importer === undefined || !importers.includes(table.importer)) {
      continue;
    }

    const accounts = given.filter((entry) => entry.table === table.table);
    const refusal = pickTableRefusal(table, accounts);

    if (refusal !== null) {
      refusals.push(refusal);
    }
  }

  return refusals;
}

function isEmptyAccount(account: TableAccount): boolean {
  return (
    account.kind === 'rows' &&
    account.imported === 0 &&
    account.skipped === 0 &&
    account.pending === 0 &&
    account.unrepresentable === 0
  );
}

function pickAccountRefusal(
  entry: GivenAccount,
  claimer: string | undefined,
  importers: readonly string[],
): Refusal | null {
  if (claimer === undefined) {
    return {
      code: 'rows-unaccounted',
      detail: `${entry.importer} accounted for table ${entry.table}, which no importer claims; claim the table in one importer's tables list, or drop the account`,
    };
  }

  if (!importers.includes(claimer)) {
    return {
      code: 'rows-unaccounted',
      detail: `${entry.importer} accounted for table ${entry.table}, which ${claimer} reconciles on its own; drop the account`,
    };
  }

  if (entry.account.kind === 'derived') {
    return entry.importer === claimer
      ? null
      : {
          code: 'rows-unaccounted',
          detail: `${entry.importer} called table ${entry.table} derived, but only ${claimer}, which claims it, may; account for the rows it reads instead`,
        };
  }

  const counts = [
    entry.account.imported,
    entry.account.skipped,
    entry.account.pending,
    entry.account.unrepresentable,
  ];

  return counts.every((count) => Number.isSafeInteger(count) && count >= 0)
    ? null
    : {
        code: 'rows-unaccounted',
        detail: `${entry.importer} gave a count for table ${entry.table} that is not a whole number of 0 or more; give each count as rows`,
      };
}

function pickTableRefusal(table: TableEntry, accounts: readonly GivenAccount[]): Refusal | null {
  const derived = accounts.filter((entry) => entry.account.kind === 'derived');

  if (derived.length > 0 && derived.length === accounts.length) {
    return null;
  }

  if (derived.length > 0) {
    return {
      code: 'rows-unaccounted',
      detail: `table ${table.table} has both a derived account and row counts; a table v2 rebuilds has no rows to count, and a table with data must count every row`,
    };
  }

  const totals = { imported: 0, skipped: 0, pending: 0, unrepresentable: 0 };

  for (const entry of accounts) {
    if (entry.account.kind === 'rows') {
      totals.imported += entry.account.imported;
      totals.skipped += entry.account.skipped;
      totals.pending += entry.account.pending;
      totals.unrepresentable += entry.account.unrepresentable;
    }
  }

  const accounted = totals.imported + totals.skipped + totals.pending + totals.unrepresentable;

  if (accounted === table.rows) {
    return null;
  }

  return {
    code: 'rows-unaccounted',
    detail: `the importers accounted for ${String(accounted)} of the ${String(table.rows)} rows of ${table.table} (imported ${String(totals.imported)}, skipped ${String(totals.skipped)}, pending ${String(totals.pending)}, unrepresentable ${String(totals.unrepresentable)}); an importer must account for every row it claims, so none is lost`,
  };
}
