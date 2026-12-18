import { toTagged } from '@zgeoff/std';
import type { ActionID, ActionRecord } from '../../types.ts';

export function buildMockActionRecord(overrides: Partial<ActionRecord> = {}): ActionRecord {
  return {
    id: toTagged<ActionID>('a-1'),
    shortID: 'a1234',
    operation: 'notes.add',
    account: null,
    actorID: 'assistant',
    cause: [],
    atMs: 0,
    rulings: [],
    reads: [],
    sources: [],
    result: 'done',
    sends: [],
    journal: null,
    ...overrides,
  };
}
