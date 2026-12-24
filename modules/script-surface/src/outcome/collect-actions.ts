import type { HeardCall, OutcomeAction } from '../types.ts';

// What a script did, as one line for each operation, what became of it and why.
export function collectActions(heard: readonly HeardCall[]): readonly OutcomeAction[] {
  const lines = new Map<string, OutcomeAction>();

  for (const call of heard) {
    if (call.operation.startsWith('scripts.')) {
      continue;
    }

    const why = pickWhy(call);
    const key = JSON.stringify([call.operation, call.kind, why]);
    const times = (lines.get(key)?.times ?? 0) + 1;

    lines.set(key, { operation: call.operation, became: call.kind, times, ...why });
  }

  return [...lines.values()];
}

function pickWhy(call: HeardCall): Pick<OutcomeAction, 'why'> {
  if (!call.answer.ok) {
    return { why: call.answer.reason };
  }

  return call.changed === undefined ? {} : { why: call.changed };
}
