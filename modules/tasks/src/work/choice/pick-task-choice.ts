import type { TaskTool } from '../../types.ts';
import type { TaskAction } from '../types.ts';
import { isCovered } from './is-covered.ts';

export interface ChoiceFacts {
  readonly tools: readonly TaskTool[];

  // The trigger the task waits for, which its actions may name as they name a tool.
  readonly waitsFor: string | null;
}

export type TaskChoice =
  | { readonly kind: 'choice'; readonly actions: readonly TaskAction[] | null }
  | { readonly kind: 'unknown'; readonly unknown: readonly string[] };

// What a task was given, each entry an operation, a trigger or an area. null is all that a task may
// hold.
export function pickTaskChoice(
  asked: readonly string[] | undefined,
  facts: ChoiceFacts,
): TaskChoice {
  if (asked === undefined) {
    return { kind: 'choice', actions: null };
  }

  const picked = asked.map((name) => ({ name, action: findAction(name, facts) }));
  const unknown = picked.flatMap((entry) => (entry.action === null ? [entry.name] : []));

  if (unknown.length > 0) {
    return { kind: 'unknown', unknown };
  }

  const actions = picked.flatMap((entry) => entry.action ?? []);

  return {
    kind: 'choice',
    actions: actions.filter(
      (action, index) => actions.findIndex((one) => one.name === action.name) === index,
    ),
  };
}

function findAction(asked: string, facts: ChoiceFacts): TaskAction | null {
  // An area reads the same with the star that says all of it.
  const name = asked.endsWith('.*') ? asked.slice(0, -2) : asked;

  const tool =
    facts.tools.find((known) => known.name === name || known.operation === name) ??
    facts.tools.find((known) => isCovered([name], known.operation));

  if (tool !== undefined) {
    return {
      name: tool.name === name ? tool.operation : name,
      source: tool.broughtBy === null ? 'nixie' : 'server',
    };
  }

  return facts.waitsFor !== null && isCovered([name], facts.waitsFor)
    ? { name, source: 'trigger' }
    : null;
}
