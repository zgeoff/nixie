import type { HeardCall, OutcomeAction } from '../types.ts';

// A call that the script never heard of has no answer, and may say why of its own.
type DidCall = Pick<HeardCall, 'operation' | 'kind' | 'changed'> &
  Partial<Pick<HeardCall, 'answer'>> & { readonly why?: string };

// What a script did, as one line for each operation, what became of it and why.
export function collectActions(calls: readonly DidCall[]): readonly OutcomeAction[] {
  const lines = new Map<string, OutcomeAction>();

  for (const call of calls) {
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

function pickWhy(call: DidCall): Pick<OutcomeAction, 'why'> {
  if (call.answer?.ok === false) {
    return { why: call.answer.reason };
  }

  const why = call.why ?? call.changed;

  return why === undefined ? {} : { why };
}
