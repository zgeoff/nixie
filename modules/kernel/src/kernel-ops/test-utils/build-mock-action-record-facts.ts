import { toTagged } from '@zgeoff/std';
import type { ActionID } from '../../types.ts';
import type { ActionRecordFacts } from '../decisions/build-action-record.ts';

export function buildMockActionRecordFacts(
  overrides: Partial<ActionRecordFacts> = {},
): ActionRecordFacts {
  return {
    actionID: toTagged<ActionID>('a-1'),
    shortID: 'a1234',
    operation: 'notes.add',
    summary: null,
    actorID: 'assistant',
    cause: [{ type: 'agent.thread', id: 't-1' }],
    askedAtMs: 100,
    state: 'done',
    rulings: [],
    reads: [],
    sources: null,
    earlierShortID: null,
    sends: [],
    ...overrides,
  };
}
