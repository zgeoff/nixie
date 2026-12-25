import { buildV1Record } from '@heynixie/v1-import/test-utils';
import type { V1SealedRecord } from '@heynixie/v1-import/test-utils';

// The moment that v1 kept of its conversation, from the user's first message to the reply that sends
// a file, with a message that v1 lost and a tool use between them.
export interface CombinedV1Moment {
  readonly momentID: string;
  readonly shortID: string;
  readonly title: string;
  readonly note: string;
  readonly reflection: {
    readonly reflectionID: string;
    readonly model: string;
    readonly text: string;
  };
  readonly toolUse: {
    readonly tool: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly result: Readonly<Record<string, unknown>>;
  };
}

// The sealed records of the moment, and of the tool use inside it.
export function buildCombinedMomentRecords(moment: CombinedV1Moment): readonly V1SealedRecord[] {
  const use = moment.toolUse;
  const written = moment.reflection;

  const buildEdit = (editedBy: string, change: unknown) => ({
    kind: 'moment_edited',
    thread: editedBy === 'model' ? 'conversation' : null,
    payload: { momentID: moment.momentID, editedBy, change },
  });

  return [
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
