import type { TaskTool } from '../../types.ts';
import { pickGivenTools } from './pick-given-tools.ts';
import { pickStandingUses } from './pick-standing-uses.ts';

export type ToolUses =
  | { readonly kind: 'uses'; readonly uses: Readonly<Record<string, number>> }
  | { readonly kind: 'unknown'; readonly unknown: readonly string[] };

export interface UseFacts {
  readonly tools: readonly TaskTool[];

  // The caps that the task has now, by operation.
  readonly kept: Readonly<Record<string, number>>;
}

// How often a run may use each tool, by the operation the tool runs, from caps that name a tool or its
// operation. A cap on a tool the task doesn't get is unknown, so none stands without effect. One that
// the task has already may stay, though its tool is away.
export function pickToolUses(
  asked: Readonly<Record<string, number>>,
  facts: UseFacts,
  actions: readonly string[] | null,
): ToolUses {
  const given = pickGivenTools(facts.tools, actions);
  const kept = pickStandingUses(facts.kept, actions);

  const picked = Object.entries(asked).map(([name, most]) => ({
    name,
    most,
    operation:
      given.find((tool) => tool.name === name || tool.operation === name)?.operation ??
      Object.keys(kept).find((operation) => operation === name),
  }));

  const unknown = picked.flatMap((cap) => (cap.operation === undefined ? [cap.name] : []));

  if (unknown.length > 0) {
    return { kind: 'unknown', unknown };
  }

  const uses: Record<string, number> = {};

  for (const cap of picked) {
    if (cap.operation !== undefined) {
      // A tool named twice, once each way, keeps the lower cap.
      uses[cap.operation] = Math.min(uses[cap.operation] ?? cap.most, cap.most);
    }
  }

  return { kind: 'uses', uses };
}
