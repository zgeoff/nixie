import type { Reference } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ImportRecord } from '@heynixie/events/import';
import type { FeatureImporter, ImportReport } from '../extension/types.ts';
import { buildHistoryImports, pickEventIDs } from '../history/build-history-imports.ts';
import { buildStagedStore } from './build-staged-store.ts';
import { refuse } from './refuse.ts';
import type { CheckedSource, Refused, StagedParts, StagedTarget } from './types.ts';

const batchSize = 500;

export interface WrittenHistory {
  readonly kind: 'written';
  readonly records: readonly ImportRecord[];
  readonly eventIDs: ReadonlyMap<number, string>;

  // each importer's report, in the order of the importers
  readonly reports: readonly ImportReport[];
}

// Writes v1's history, and then the old events of each feature importer. It comes before every new
// event, because the log takes no old event once it holds a new one.
export async function writeHistory(
  staged: StagedTarget,
  importers: readonly FeatureImporter[],
  checked: CheckedSource,
  parts: StagedParts,
): Promise<WrittenHistory | Refused> {
  const eventIDs = pickEventIDs(checked.snapshot.records, () => crypto.randomUUID());
  const target = buildStagedStore(staged, eventIDs, parts);

  const extraReferences = new Map<number, Reference[]>();

  for (const importer of importers) {
    const asked = importer.historyReferences?.(checked.source);
    const found = asked === undefined ? new Map<number, readonly Reference[]>() : await asked;

    for (const [sequence, references] of found) {
      if (!eventIDs.has(sequence)) {
        return refuse([
          {
            code: 'staging-failed',
            detail: `${importer.name}: no v1 record has sequence ${String(sequence)}, so no history event can carry its reference`,
          },
        ]);
      }

      extraReferences.set(sequence, [...(extraReferences.get(sequence) ?? []), ...references]);
    }
  }

  const records = buildHistoryImports({
    records: checked.snapshot.records,
    eventIDs,
    extraReferences,
    keyStates: checked.keyStates,
    opened: checked.opened,
    actors: { ownerID: target.actors.ownerID, assistantID: target.actors.assistantID },
  });

  for (let start = 0; start < records.length; start += batchSize) {
    const batch = records.slice(start, start + batchSize);

    const result = await staged.write((tx, log) => importEvents(tx, log, batch));

    if (result.kind === 'refused') {
      return refuse([
        { code: 'staging-failed', detail: `history: ${result.reason}: ${result.detail}` },
      ]);
    }
  }

  const reports: ImportReport[] = [];

  for (const importer of importers) {
    const report = await importer.run(checked.source, target);

    reports.push(report);
  }

  const refusals = reports.flatMap((report) => report.refusals ?? []);

  return refusals.length > 0 ? refuse(refusals) : { kind: 'written', records, eventIDs, reports };
}
