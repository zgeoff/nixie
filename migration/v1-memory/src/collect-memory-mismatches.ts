import type { Mismatch } from '@heynixie/v1-import/extension';
import type { StagedItem, StagedVersion } from './read-staged-items.ts';
import type { ImportedItem, ImportedVersion, MemoryPlan, V1ItemRow } from './types.ts';

// Checks each staged item against v1's item row and the plan: short ID, state, pin, newest version,
// and each version's text, labels, facts, cites and why its text is gone. A left-out item stages
// nothing. A mismatch names IDs and version numbers, never text.
export function collectMemoryMismatches(
  plan: MemoryPlan,
  staged: readonly StagedItem[],
  v1Items: readonly V1ItemRow[],
  citable: ReadonlySet<number>,
): readonly Mismatch[] {
  const byID = new Map(staged.map((item) => [item.itemID, item]));
  const rows = new Map(v1Items.map((row) => [row.item_id, row]));

  const leftOut = plan.inaccessible.flatMap((item) =>
    (byID.get(item.itemID)?.versions.length ?? 0) === 0
      ? []
      : [
          {
            what: 'memory-item-left-out',
            detail: `v1 memory item ${item.itemID} is left out but staged`,
          },
        ],
  );

  const imported = plan.items.flatMap((item) => {
    const found = byID.get(item.itemID);
    const row = rows.get(item.itemID);

    if (found === undefined || found.versions.length === 0 || row === undefined) {
      return [mismatch('memory-item-missing', item, 'has no staged version')];
    }

    return [
      ...collectItemMismatches(item, found, row),
      ...collectVersionMismatches(item, found, citable),
    ];
  });

  return [...leftOut, ...imported];
}

function mismatch(what: string, item: ImportedItem, problem: string): Mismatch {
  return { what, detail: `v1 memory item ${item.itemID} ${problem}` };
}

function collectItemMismatches(item: ImportedItem, found: StagedItem, row: V1ItemRow): Mismatch[] {
  const isForgotten = row.state === 'forgotten' || row.state === 'forgetting';
  const state = isForgotten ? 'forgotten' : row.state;
  const stagedState = pickStagedState(found);
  const isPinned = !isForgotten && row.is_pinned === 1;
  const newest = found.versions.at(-1)?.version;

  return [
    ...(found.shortID === item.shortID
      ? []
      : [mismatch('memory-item-short-id', item, 'has another short ID')]),
    ...(stagedState === state
      ? []
      : [mismatch('memory-item-state', item, `is ${state} in v1 and ${stagedState} staged`)]),
    ...(found.isPinned === isPinned
      ? []
      : [mismatch('memory-item-pin', item, `is ${isPinned ? '' : 'not '}pinned in v1`)]),
    ...(newest === row.version
      ? []
      : [
          mismatch(
            'memory-item-version',
            item,
            `is at version ${String(row.version)} in v1 and ${String(newest)} staged`,
          ),
        ]),
  ];
}

function pickStagedState(found: StagedItem): string {
  if (found.versions.at(-1)?.isErased === true) {
    return 'forgotten';
  }

  return found.isRetired ? 'retired' : 'active';
}

function collectVersionMismatches(
  item: ImportedItem,
  found: StagedItem,
  citable: ReadonlySet<number>,
): Mismatch[] {
  const expected = item.versions.map((version) => version.version);
  const actual = found.versions.map((version) => version.version);

  if (expected.join(',') !== actual.join(',')) {
    return [
      mismatch(
        'memory-item-versions',
        item,
        `has versions ${expected.join(', ')} in v1 and ${actual.join(', ')} staged`,
      ),
    ];
  }

  return item.versions.flatMap((version, index) => {
    const staged = found.versions[index];
    const label = `version ${String(version.version)}`;

    if (staged === undefined) {
      return [mismatch('memory-version-missing', item, `has no staged ${label}`)];
    }

    const cites = version.citedSequences.filter((sequence) => citable.has(sequence)).length;

    return [
      ...collectContentMismatches(item, version, staged),
      ...(isSameFacts(version, staged)
        ? []
        : [
            mismatch(
              'memory-version-facts',
              item,
              `${label} has another subject, provenance or end`,
            ),
          ]),
      ...(staged.sourceStates.length === cites
        ? []
        : [
            mismatch(
              'memory-version-cites',
              item,
              `${label} cites ${String(cites)} sources in v1 and ${String(staged.sourceStates.length)} staged`,
            ),
          ]),
      ...(staged.sourceStates.includes('unknown')
        ? [mismatch('memory-version-source', item, `${label} cites a source the log never held`)]
        : []),
    ];
  });
}

function collectContentMismatches(
  item: ImportedItem,
  version: ImportedVersion,
  staged: StagedVersion,
): Mismatch[] {
  const content = version.content;
  const label = `version ${String(version.version)}`;

  if (content.kind === 'gone') {
    const stagedGone = staged.isErased ? (staged.keyGone ?? 'forgotten') : 'present';

    return stagedGone === content.gone
      ? []
      : [
          mismatch(
            'memory-version-gone',
            item,
            `${label} is ${content.gone} in v1 and ${stagedGone} staged`,
          ),
        ];
  }

  const isSame =
    !staged.isErased &&
    staged.text === content.text &&
    staged.gist === content.gist &&
    staged.topic === content.topic &&
    staged.triggers?.join('\n') === content.triggers.join('\n');

  return isSame ? [] : [mismatch('memory-version-text', item, `${label} differs from v1`)];
}

function isSameFacts(version: ImportedVersion, staged: StagedVersion): boolean {
  return (
    staged.subject === version.subject &&
    staged.provenance === (version.words.isOwn ? 'owner' : 'untrusted') &&
    staged.untilMs === version.untilMs
  );
}
