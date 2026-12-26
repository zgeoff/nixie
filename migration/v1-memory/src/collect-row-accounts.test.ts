import { expect, test } from 'bun:test';
import { collectRowAccounts } from './collect-row-accounts.ts';

function setupTest() {
  return { collect: collectRowAccounts };
}

test.each([
  {
    gone: 'lost',
    labelsGone: { removed: [], discarded: [], lost: [21] },
    account: { imported: 1, skipped: 0, unrepresentable: 1 },
    reason:
      'label revisions that lost their value with their v1 key, so their versions arrive with no labels',
  },
  {
    gone: 'discarded',
    labelsGone: { removed: [], discarded: [21], lost: [] },
    account: { imported: 1, skipped: 1, unrepresentable: 0 },
    reason:
      'label revisions whose v1 key v1 cleanup discarded, so their versions arrive with no labels',
  },
  {
    gone: 'removed',
    labelsGone: { removed: [21], discarded: [], lost: [] },
    account: { imported: 1, skipped: 1, unrepresentable: 0 },
    reason: 'label revisions a v1 forget or purge removed, so their versions arrive with no labels',
  },
] as const)(
  '#collectRowAccounts accounts a label revision that reads $gone apart from the imported ones',
  (row) => {
    const ctx = setupTest();

    const accounts = ctx.collect(
      {
        items: [],
        versions: [],
        labels: [
          {
            item_id: 'item-1',
            revision: 1,
            version: 1,
            sequence: 11,
            recorded_at: 1100,
            sealed: '',
          },
          {
            item_id: 'item-1',
            revision: 2,
            version: 2,
            sequence: 21,
            recorded_at: 2100,
            sealed: '',
          },
        ],
        records: [],
        keys: [],
        openProposals: 0,
        purgingItemIDs: new Set(),
        bridges: new Set(),
        quotedKeyIDs: new Map(),
        forgettingSequences: new Set(),
      },
      {
        refusals: [],
        inaccessible: [],
        items: [
          {
            itemID: 'item-1',
            shortID: 'kfern',
            isForgotten: false,
            skippedVersions: 0,
            labelSequences: [11],
            labelsGone: row.labelsGone,
            retired: null,
            pinned: null,
            versions: [],
          },
        ],
      },
    );

    expect({
      labels: accounts.accounted['memory_labels'],
      excluded: accounts.excluded.filter(
        (entry) => entry.table === 'memory_labels' && entry.rows > 0,
      ),
    }).toStrictEqual({
      labels: { kind: 'rows', ...row.account, pending: 0 },
      excluded: [{ table: 'memory_labels', rows: 1, reason: row.reason }],
    });
  },
);
