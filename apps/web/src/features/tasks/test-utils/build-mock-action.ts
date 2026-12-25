import type { OutputOf } from '@heynixie/contract';

type ActionRecord = OutputOf<'kernel.activity'>['records'][number];

interface MockAction {
  readonly id: string;
  readonly result: ActionRecord['result'];
  readonly sentence: string;

  // how far its one send is, or left out for an action that sends nothing
  readonly state?: ActionRecord['sends'][number]['state'];
}

// One action that a task has under way.
export function buildMockAction(action: MockAction): ActionRecord {
  return {
    id: action.id,
    shortID: `act_${action.id}`,
    operation: 'shed.work',
    summary: { sentence: action.sentence, fields: [] },
    actorID: 'actor-task',
    cause: [],
    atMs: 1_800_000_000_000,
    rulings: [],
    reads: [],
    sources: [],
    result: action.result,
    sends:
      action.state === undefined
        ? []
        : [{ sendID: `${action.id}/send`, outcome: 'pending', state: action.state, sources: [] }],
  };
}
