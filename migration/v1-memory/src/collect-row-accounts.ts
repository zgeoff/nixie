import type { ImportReport, TableAccount } from '@heynixie/v1-import/extension';
import type { Gone, InaccessibleItem, MemoryPlan, V1MemoryRows } from './types.ts';

interface RowAccounts {
  readonly accounted: Readonly<Record<string, TableAccount>>;
  readonly excluded: ImportReport['excluded'];
}

// Each item's own rows, counted from what the plan made of them, so a row no item owns is in no
// count and the import refuses it. An item left out lists its rows with its IDs and the reason;
// those whose text v1 lost count as unrepresentable, the rest as skipped.
export function collectRowAccounts(rows: V1MemoryRows, plan: MemoryPlan): RowAccounts {
  const planned = new Set(plan.items.map((item) => item.itemID));
  const leftOut = new Set(plan.inaccessible.map((item) => item.itemID));

  const lost = plan.inaccessible.filter((item) => item.gone === 'lost');
  const notLost = plan.inaccessible.filter((item) => item.gone !== 'lost');
  const versionsImported = plan.items.reduce((sum, item) => sum + item.versions.length, 0);
  const versionsPurged = plan.items.reduce((sum, item) => sum + item.skippedVersions, 0);

  const labelsImported = new Set(plan.items.flatMap((item) => item.labelSequences));

  const purgedVersions = new Set(
    plan.items.flatMap((item) =>
      Array.from(
        { length: item.skippedVersions },
        (_, index) => `${item.itemID}/${String(index + 1)}`,
      ),
    ),
  );

  const labelsGone = {
    removed: new Set(plan.items.flatMap((item) => item.labelsGone.removed)),
    discarded: new Set(plan.items.flatMap((item) => item.labelsGone.discarded)),
    lost: new Set(plan.items.flatMap((item) => item.labelsGone.lost)),
  };

  const isGone = (sequence: number) =>
    labelsGone.removed.has(sequence) ||
    labelsGone.discarded.has(sequence) ||
    labelsGone.lost.has(sequence);

  const unimportedLabels = rows.labels.filter(
    (row) => planned.has(row.item_id) && !labelsImported.has(row.sequence) && !isGone(row.sequence),
  );

  const labelsPurged = unimportedLabels.filter((row) =>
    purgedVersions.has(`${row.item_id}/${String(row.version)}`),
  ).length;

  const labelsReplaced = unimportedLabels.length - labelsPurged;

  const keysKept = rows.keys.filter(
    (row) => planned.has(row.item_id) || leftOut.has(row.item_id),
  ).length;

  return {
    accounted: {
      memory_items: buildAccount({
        imported: plan.items.length,
        skipped: notLost.length,
        unrepresentable: lost.length,
      }),
      memory_versions: buildAccount({
        imported: versionsImported,
        skipped: versionsPurged + sumRows(notLost, 'versionRows'),
        unrepresentable: sumRows(lost, 'versionRows'),
      }),
      memory_labels: buildAccount({
        imported: labelsImported.size,
        skipped:
          labelsPurged +
          labelsReplaced +
          labelsGone.removed.size +
          labelsGone.discarded.size +
          sumRows(notLost, 'labelRows'),
        unrepresentable: labelsGone.lost.size + sumRows(lost, 'labelRows'),
      }),
      memory_item_keys: buildAccount({ imported: 0, skipped: keysKept, unrepresentable: 0 }),
    },
    excluded: [
      ...plan.inaccessible.flatMap((item) => collectLeftOutRows(item)),
      {
        table: 'memory_versions',
        rows: versionsPurged,
        reason: 'versions a finished v1 purge removed',
      },
      {
        table: 'memory_labels',
        rows: labelsPurged,
        reason: 'label revisions of versions a finished v1 purge removed',
      },
      {
        table: 'memory_labels',
        rows: labelsGone.removed.size,
        reason:
          'label revisions a v1 forget or purge removed, so their versions arrive with no labels',
      },
      {
        table: 'memory_labels',
        rows: labelsGone.discarded.size,
        reason:
          'label revisions whose v1 key v1 cleanup discarded, so their versions arrive with no labels',
      },
      {
        table: 'memory_labels',
        rows: labelsGone.lost.size,
        reason:
          'label revisions that lost their value with their v1 key, so their versions arrive with no labels',
      },
      {
        table: 'memory_labels',
        rows: labelsReplaced,
        reason: 'label revisions replaced before the next version',
      },
      {
        table: 'memory_item_keys',
        rows: keysKept,
        reason: 'v1 record keys; v2 seals each version under its own',
      },
    ],
  };
}

interface AccountRows {
  readonly imported: number;
  readonly skipped: number;
  readonly unrepresentable: number;
}

function buildAccount(rows: AccountRows): TableAccount {
  return { kind: 'rows', ...rows, pending: 0 };
}

function sumRows(items: readonly InaccessibleItem[], rows: 'versionRows' | 'labelRows'): number {
  return items.reduce((sum, item) => sum + item[rows], 0);
}

const GONE_REASONS: Readonly<Record<Gone, string>> = {
  purged:
    'was removed by a finished v1 purge of the evidence it quoted; in v1 edit the item so its newest version is readable, or forget it',
  lost: 'lost its text with its v1 key; restore the v1 key store from a backup, or in v1 edit or forget the item',
  discarded:
    'had its v1 key discarded by v1 cleanup; in v1 edit the item so its newest version is readable, or forget it',
  forgotten:
    'was erased by a v1 forget of a record it quoted; in v1 edit the item so its newest version is readable, or forget it',
};

function collectLeftOutRows(item: InaccessibleItem): ImportReport['excluded'] {
  const name = `memory item ${item.shortID} (${item.itemID})`;

  return [
    {
      table: 'memory_items',
      rows: 1,
      reason: `${name}: its newest version ${String(item.version)} ${GONE_REASONS[item.gone]}, then stop v1 and import again. It is left out, and no older text stands in`,
    },
    {
      table: 'memory_versions',
      rows: item.versionRows,
      reason: `the versions of ${name}, left out with it`,
    },
    {
      table: 'memory_labels',
      rows: item.labelRows,
      reason: `the label revisions of ${name}, left out with it`,
    },
  ];
}
