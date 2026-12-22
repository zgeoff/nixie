import { NOT_PORTED, RUN_TYPE } from './constants.ts';
import type { ActionScope, FieldsReading } from './types.ts';

type ContextsResult =
  | {
      readonly kind: 'contexts';
      readonly cause: readonly string[] | null;
      readonly isBroadened: boolean;
      readonly attention: readonly string[];
    }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

// A task's context is a task run's cause. The conversation's alone needs an except block, which
// the rule builder adds from the scope.
export function pickContexts(contexts: unknown, reading: FieldsReading): ContextsResult {
  if (!Array.isArray(contexts)) {
    return { kind: 'contexts', cause: null, isBroadened: false, attention: [] };
  }

  const others = contexts.filter((name) => name !== 'task' && name !== 'conversation').map(String);

  if (reading.role === 'grant') {
    return pickGrantContexts(others, reading.scope);
  }

  if (reading.scope === 'any' && others.length === 0) {
    return { kind: 'contexts', cause: null, isBroadened: false, attention: [] };
  }

  const what =
    others.length > 0
      ? `the context ${others.join(', ')}`
      : "a task's actions from the conversation's";

  return {
    kind: 'contexts',
    cause: null,
    isBroadened: true,
    attention: [`v2 can't yet tell ${what} apart, so the rule holds its actions in every context`],
  };
}

// A grant to a task's actions becomes one to a task run's, since every run carries tasks.run.
function pickGrantContexts(others: readonly string[], scope: ActionScope): ContextsResult {
  if (others.length > 0) {
    return {
      kind: 'unrepresentable',
      reason: `it names the context ${others.join(', ')}, ${NOT_PORTED}`,
    };
  }

  if (scope === 'conversation') {
    return {
      kind: 'unrepresentable',
      reason:
        "it allows only the conversation's actions, and v2 can't yet tell those from every task's",
    };
  }

  return {
    kind: 'contexts',
    cause: scope === 'task' ? [RUN_TYPE] : null,
    isBroadened: false,
    attention: [],
  };
}
