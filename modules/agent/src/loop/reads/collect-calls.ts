import { SILENT_END_NAME } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';

type InputRecord = Extract<LoopRecord, { kind: 'tool-use-input' }>;

type EndRecord = Extract<LoopRecord, { kind: 'tool-use-ended' }>;

// One tool use of a transcript, as its records tell it with no words.
export interface CallRecords {
  readonly name: string;
  readonly input: InputRecord;

  // null while it runs.
  readonly ended: EndRecord | null;
}

// Every tool use, oldest first, without the loop's own that ends a turn in silence. A provider may
// number its tool uses afresh in each answer, so each end goes to the newest use of its ID.
export function collectCalls(records: readonly LoopRecord[]): readonly CallRecords[] {
  const names = new Map<string, string>();
  const newest = new Map<string, number>();

  const calls: CallRecords[] = [];

  for (const record of records) {
    if (record.kind === 'message') {
      for (const ref of record.toolUses) {
        names.set(ref.id, ref.name);
      }
    }

    if (record.kind === 'tool-use-input') {
      const name = names.get(record.toolUseID);

      if (name !== undefined) {
        newest.set(record.toolUseID, calls.length);
        calls.push({ name, input: record, ended: null });
      }
    }

    if (record.kind === 'tool-use-ended') {
      const index = newest.get(record.toolUseID);
      const call = index === undefined ? undefined : calls[index];

      if (index !== undefined && call !== undefined) {
        calls[index] = { ...call, ended: record };
      }
    }
  }

  return calls.filter((call) => call.name !== SILENT_END_NAME);
}
