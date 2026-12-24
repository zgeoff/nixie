import type { TaskTool } from '../../types.ts';
import { pickGivenTools } from './pick-given-tools.ts';

// The caps that a run can keep now: those on tools that it still gets.
export function pickStandingUses(
  uses: Readonly<Record<string, number>>,
  tools: readonly TaskTool[],
  actions: readonly string[] | null,
): Readonly<Record<string, number>> {
  const given = new Set(pickGivenTools(tools, actions).map((tool) => tool.operation));

  return Object.fromEntries(Object.entries(uses).filter(([operation]) => given.has(operation)));
}
