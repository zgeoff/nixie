import type { TaskTool } from '../../types.ts';
import type { TaskAction } from '../types.ts';
import { isCovered } from './is-covered.ts';
import { isNamedOnly } from './is-named-only.ts';

export interface ChoiceFacts {
  readonly tools: readonly TaskTool[];

  // What a task may wait for, which its actions name as they name a tool.
  readonly triggers: readonly string[];
}

export type TaskChoice =
  | { readonly kind: 'choice'; readonly actions: readonly TaskAction[] | null }
  | { readonly kind: 'unknown'; readonly unknown: readonly string[] };

// What a task was given, each entry an operation or a trigger. An area stands for what it holds now, so
// what joins it later is none of the task's. null is all that a task may hold.
export function pickTaskChoice(asked: readonly string[] | null, facts: ChoiceFacts): TaskChoice {
  if (asked === null) {
    return { kind: 'choice', actions: null };
  }

  const picked = asked.map((name) => ({ name, actions: collectActions(name, facts) }));
  const unknown = picked.filter((entry) => entry.actions.length === 0).map((entry) => entry.name);

  if (unknown.length > 0) {
    return { kind: 'unknown', unknown };
  }

  const actions = new Map(
    picked.flatMap((entry) => entry.actions.map((action) => [action.name, action] as const)),
  );

  return { kind: 'choice', actions: [...actions.values()] };
}

function collectActions(asked: string, facts: ChoiceFacts): readonly TaskAction[] {
  // An area reads the same with the star that says all of it.
  const name = asked.endsWith('.*') ? asked.slice(0, -2) : asked;
  const tool = facts.tools.find((known) => known.name === name || known.operation === name);

  if (tool !== undefined) {
    return [toAction(tool)];
  }

  return [
    ...facts.tools
      .filter((known) => isCovered([name], known.operation) && !isNamedOnly(known.operation))
      .map((known) => toAction(known)),
    ...facts.triggers
      .filter((trigger) => isCovered([name], trigger))
      .map((trigger) => ({ name: trigger, source: 'trigger' as const })),
  ];
}

function toAction(tool: TaskTool): TaskAction {
  return { name: tool.operation, source: tool.broughtBy === null ? 'nixie' : 'server' };
}
