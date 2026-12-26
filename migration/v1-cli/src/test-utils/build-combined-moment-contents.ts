import { buildV1Record } from '@heynixie/v1-import/test-utils';
import type { V1SealedRecord } from '@heynixie/v1-import/test-utils';
import { buildV1MomentSQL } from '@heynixie/v1-moments/test-utils';
import type { CombinedV1Moment } from './build-combined-moment.ts';

// The sealed records of the moment and of the tool use inside it, and the rows of v1's tables for it.
export function buildCombinedMomentContents(moment: CombinedV1Moment) {
  const use = moment.toolUse;
  const written = moment.reflection;

  const buildEdit = (editedBy: string, change: unknown) => ({
    kind: 'moment_edited',
    thread: editedBy === 'model' ? 'conversation' : null,
    payload: { momentID: moment.momentID, editedBy, change },
  });

  const records: readonly V1SealedRecord[] = [
    buildSealedRecord(
      6,
      {
        kind: 'tool_called',
        thread: 'conversation',
        payload: { callID: 'call-1', tool: use.tool },
      },
      { input: use.input },
    ),
    buildSealedRecord(
      7,
      {
        kind: 'tool_result',
        thread: 'conversation',
        parent: 6,
        payload: { callID: 'call-1', outcome: 'result' },
      },
      { result: use.result },
    ),
    buildSealedRecord(
      900,
      {
        kind: 'moment_kept',
        thread: 'conversation',
        payload: {
          momentID: moment.momentID,
          firstSequence: 2,
          lastSequence: 11,
          keptBy: 'model',
        },
      },
      { title: moment.title },
    ),
    buildSealedRecord(901, buildEdit('owner', { kind: 'note' }), { note: moment.note }),
    buildSealedRecord(
      902,
      buildEdit('model', {
        kind: 'reflection',
        reflectionID: written.reflectionID,
        model: written.model,
      }),
      { reflection: written.text },
    ),
  ];

  const extraSQL = buildV1MomentSQL({
    moments: [
      {
        momentID: moment.momentID,
        shortID: moment.shortID,
        thread: 'conversation',
        firstSequence: 2,
        lastSequence: 11,
        state: 'active',
        keptSequence: 900,
      },
    ],
    reflections: [{ reflectionID: written.reflectionID, momentID: moment.momentID }],
    links: [],
  });

  return { records, extraSQL };
}

interface WordedRecord {
  readonly kind: string;
  readonly thread: string | null;
  readonly parent?: number;
  readonly payload: unknown;
}

function buildSealedRecord(
  sequence: number,
  record: WordedRecord,
  content: unknown,
): V1SealedRecord {
  return {
    record: buildV1Record({ ...record, sequence, payload: JSON.stringify(record.payload) }),
    keyID: `c0de0000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    content: JSON.stringify(content),
  };
}
