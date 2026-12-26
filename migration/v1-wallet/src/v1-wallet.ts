import { importEvents } from '@heynixie/events/import';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { buildWalletRecords } from '@heynixie/wallet/import';
import { z } from 'zod';
import { buildHistoryCopies } from './build-history-copies.ts';
import { collectWalletMismatches } from './collect-wallet-mismatches.ts';
import { readStagedItems } from './read-staged-items.ts';
import { readStagedWallet } from './read-staged-wallet.ts';
import { readV1Purchases } from './read-v1-purchases.ts';
import { toWalletImport } from './to-wallet-import.ts';

// Imports what v1 bought with your cards. The cards themselves come over with the vault.
export function v1Wallet(): FeatureImporter {
  return {
    name: 'wallet',
    tables: ['wallet_purchases'],
    check: (source) => Promise.resolve(readRefusals(source)),
    historyReferences: (source) => Promise.resolve(buildHistoryCopies(source)),
    run: (source, target) => writeWalletImport(source, target),
    verify: (source, target) => readMismatches(source, target),
  };
}

function readRefusals(source: V1Source): readonly Refusal[] {
  try {
    readV1Purchases(source);

    return [];
  } catch (error) {
    if (!(error instanceof z.ZodError)) {
      throw error;
    }

    const column = error.issues[0]?.path.at(-1)?.toString() ?? 'a column';

    return [
      {
        code: 'source-damaged',
        detail: `the v1 purchases can't be read: ${column} holds a value that v1 never writes. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ];
  }
}

const FORGOTTEN_IN_CALLS = {
  what: 'what a forgotten purchase bought, in the old record of its payment',
  detail:
    'Forgetting a purchase in v1 left the call that paid and its result in the history, and they can still say what was bought. Forgetting the purchase again erases them.',
};

async function writeWalletImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const read = await readRecords(source, target);

  if (read.staged.damaged.length > 0) {
    return {
      counts: {},
      accounted: {},
      excluded: [],
      refusals: read.staged.damaged.map((sequence) => ({
        code: 'source-damaged',
        detail: `v1 record ${String(sequence)} of a purchase doesn't say what was bought. Restore the v1 data from a backup taken by v1, and import again.`,
      })),
    };
  }

  const result = await target.write((tx, log) => importEvents(tx, log, read.records));

  if (result.kind === 'refused') {
    throw new Error(`no purchase was brought in: ${result.detail}`);
  }

  const count = read.purchases.length;

  return {
    counts: {
      'wallet.purchases': count,
      'wallet.forgotten': read.staged.forgottenCount,
      'wallet.lost': read.staged.lostCount,
    },
    accounted: {
      wallet_purchases: {
        kind: 'rows',
        imported: count,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
    },
    excluded: [],
    unseen: read.staged.forgottenCount === 0 ? [] : [FORGOTTEN_IN_CALLS],
  };
}

async function readRecords(source: V1Source, target: StagedStore) {
  const purchases = readV1Purchases(source);

  const staged = await readStagedItems(target, purchases);

  const records = buildWalletRecords(
    toWalletImport(purchases, {
      actors: target.actors,
      eventIDOf: target.eventIDOf,
      newID: () => crypto.randomUUID(),
      items: staged.items,
    }),
  );

  return { purchases, staged, records };
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const read = await readRecords(source, target);
  const kept = await readStagedWallet(target);

  const expected = read.records.map((record) => ({
    kind: record.kind,
    subjectID: record.subject.id,
    atMs: record.atMs,
    clear: record.clear ?? {},
    payload: record.content.kind === 'present' ? record.content.payload : null,
  }));

  return collectWalletMismatches(expected, kept);
}
