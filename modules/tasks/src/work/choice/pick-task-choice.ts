import type { TaskTool } from '../../types.ts';
import { isCovered } from './is-covered.ts';

export interface ChoiceFacts {
  readonly tools: readonly TaskTool[];

  // The trigger the task waits for, which its actions may name as they name a tool.
  readonly waitsFor: string | null;
}

export type TaskChoice =
  | { readonly kind: 'choice'; readonly actions: readonly string[] | null }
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

  return { kind: 'choice', actions: [...new Set(picked.flatMap((entry) => entry.action ?? []))] };
}

function findAction(name: string, facts: ChoiceFacts): string | null {
  const tool = facts.tools.find((known) => known.name === name || known.operation === name);

  if (tool !== undefined) {
    return tool.operation;
  }

  const covers =
    facts.tools.some((known) => isCovered([name], known.operation)) ||
    (facts.waitsFor !== null && isCovered([name], facts.waitsFor));

  return covers ? name : null;
}
