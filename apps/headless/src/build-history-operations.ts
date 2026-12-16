import type { Operation, Parsed } from '@heynixie/handoff/runtime';
import type { ErasableFields, Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { isRecord } from '@zgeoff/std';

export interface HistoryInput {
  // the sequence to read after, exclusive; 0 reads from the start
  readonly afterSequence: number;

  // at most this many records, from 1 to 100
  readonly limit: number;
}

// Whether a record's sealed fields are there to open. 'forgotten' means an erasure removed its key.
export type HistoryContent = 'forgotten' | 'none' | 'readable' | 'unreadable';

export interface HistoryEntry {
  readonly sequence: number;
  readonly kind: string;
  readonly content: HistoryContent;
}

export interface HistoryOperations {
  readonly 'history.read': Operation<HistoryInput, { readonly records: readonly HistoryEntry[] }>;
}

const maxLimit = 100;

export interface HistoryOperationDeps {
  readonly log: Log;
}

const contentByStatus: Readonly<Record<ErasableFields['status'], HistoryContent>> = {
  none: 'none',
  readable: 'readable',
  shredded: 'forgotten',
  unreadable: 'unreadable',
};

// A page of the working copy's log, oldest first. Each entry names the record and whether its
// sealed fields survive, and carries no payload and no decrypted field.
export function buildHistoryOperations(deps: HistoryOperationDeps): HistoryOperations {
  return {
    'history.read': {
      parse: parseHistoryInput,
      run: async (input) => {
        const read = await readRecords(deps.log, {
          afterSequence: input.afterSequence,
          limit: input.limit,
          order: 'oldest',
        });

        return {
          records: read.map((entry) => ({
            sequence: entry.record.sequence,
            kind: entry.record.kind,
            content: contentByStatus[entry.record.erasable.status],
          })),
        };
      },
    },
  };
}

export function parseHistoryInput(input: unknown): Parsed<HistoryInput> {
  if (!isRecord(input) || Object.keys(input).length !== 2) {
    return { kind: 'invalid', issue: 'send { afterSequence, limit }' };
  }

  const afterSequence = input['afterSequence'];
  const limit = input['limit'];

  if (
    typeof afterSequence !== 'number' ||
    !Number.isSafeInteger(afterSequence) ||
    afterSequence < 0
  ) {
    return { kind: 'invalid', issue: 'set afterSequence to a whole number, 0 or more' };
  }

  if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > maxLimit) {
    return { kind: 'invalid', issue: `set limit to a whole number from 1 to ${String(maxLimit)}` };
  }

  return { kind: 'valid', input: { afterSequence, limit } };
}
