import type { EventEnvelope, PayloadRead } from '@heynixie/events';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import type { V1NotebookRecord, V1NotebookSource, V1Sealed } from './types';

// Fills in each sealed record's content from the staged history at the v1 sequence: the opened
// { fields }, erased with a time when a forget removed the key, or erased with none and a clear
// part that says whether the key was lost or discarded by v1's cleanup.
export function readStagedNotebookSource(
  source: V1NotebookSource,
  target: StagedStore,
): Promise<V1NotebookSource> {
  return target.read(async (tx, log) => {
    const records: V1NotebookRecord[] = [];

    for (const record of source.records) {
      if (record.sealed.kind === 'unchecked') {
        const eventID = target.eventIDOf(record.sequence);

        const read = await log.readPayload(tx, eventID);

        const envelope = read.kind === 'erased' ? await log.readEnvelope(tx, eventID) : undefined;

        records.push({ ...record, sealed: pickStagedSealed(read, pickKeyGone(envelope)) });
      } else {
        records.push(record);
      }
    }

    return { ...source, records };
  });
}

type KeyGone = 'lost' | 'discarded' | null;

function pickStagedSealed(read: PayloadRead, keyGone: KeyGone): V1Sealed {
  return match(read)
    .returnType<V1Sealed>()
    .with({ kind: 'present' }, (present) =>
      'fields' in present.payload
        ? { kind: 'open', fields: present.payload['fields'] }
        : { kind: 'unreadable' },
    )
    .with({ kind: 'erased' }, (erased) => {
      if (erased.erasedAtMs !== null) {
        return { kind: 'forgotten' };
      }

      return keyGone === null ? { kind: 'unreadable' } : { kind: keyGone };
    })
    .with({ kind: 'missing' }, { kind: 'damaged' }, () => ({ kind: 'unreadable' }))
    .exhaustive();
}

function pickKeyGone(envelope: EventEnvelope | null | undefined): KeyGone {
  const v1 = envelope?.clear['v1'];

  if (typeof v1 !== 'object' || v1 === null) {
    return null;
  }

  const keyGone = Object.entries(v1).find(([key]) => key === 'keyGone')?.[1];

  return keyGone === 'lost' || keyGone === 'discarded' ? keyGone : null;
}
