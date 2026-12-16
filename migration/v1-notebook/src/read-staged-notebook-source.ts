import type { PayloadRead } from '@heynixie/events';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import type { V1NotebookSource, V1Sealed } from './types';

// Fills in each sealed notebook record's content from the staged history, which the general
// importer already opened and checked. The history event for a v1 record has the v1 sequence, and
// holds the opened content as { fields }, or is erased when a forget removed the record's key.
export function readStagedNotebookSource(
  source: V1NotebookSource,
  target: StagedStore,
): V1NotebookSource {
  return target.transaction((sql, log) => ({
    ...source,
    records: source.records.map((record) => {
      if (record.sealed.kind !== 'unchecked') {
        return record;
      }

      const read = log.readPayload(sql, target.eventIDOf(record.sequence));

      return { ...record, sealed: pickStagedSealed(read) };
    }),
  }));
}

function pickStagedSealed(read: PayloadRead): V1Sealed {
  return match(read)
    .returnType<V1Sealed>()
    .with({ kind: 'present' }, (present) =>
      'fields' in present.payload
        ? { kind: 'open', fields: present.payload['fields'] }
        : { kind: 'unreadable' },
    )
    .with({ kind: 'erased' }, () => ({ kind: 'forgotten' }))
    .with({ kind: 'missing' }, () => ({ kind: 'unreadable' }))
    .exhaustive();
}
