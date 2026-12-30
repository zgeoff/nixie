import type { DescriptionField } from '@heynixie/kernel';
import type { AgentsOptions } from '../types.ts';
import { describeEveryTool } from './describe-every-tool.ts';
import { describeLimit } from './describe-limit.ts';
import type { AgentDraft } from './types.ts';

type CardOptions = Pick<AgentsOptions, 'keptAccess' | 'keptOperations' | 'memoryOperations'>;

// The settings a card shows, then all that the agent may do: with shared memory, every tool, or
// each tool asked for on a line of its own, and what it does with no tool.
export function describeAgentFields(draft: AgentDraft, options: CardOptions): DescriptionField[] {
  const words = [
    ['Persona', draft.persona],
    ['Instructions', draft.instructions],
    ['Model', draft.model],
  ] as const;

  const settings = words.flatMap(([label, value]) => (value === null ? [] : [{ label, value }]));
  const hasMemory = draft.memory ?? true;

  const unasked =
    options.keptAccess === undefined ? [] : [{ label: 'With no tool', value: options.keptAccess }];

  return [
    ...settings,
    { label: 'Shared memory', value: describeMemory(hasMemory, options) },
    ...describeTools(draft.tools, hasMemory),
    describeLimit('accounts', draft.accounts ?? null),
    describeLimit('skills', draft.skills ?? null),
    describeLimit('places', draft.places ?? null),
    ...unasked,
  ];
}

function describeMemory(isOn: boolean, options: CardOptions): string {
  if (!isOn) {
    return 'Off';
  }

  // A kept operation that reaches the memory runs with no tool asked for.
  const isRead = options.keptOperations.some((name) => options.memoryOperations.includes(name));

  return isRead ? 'On, and read as each of its turns begins' : 'On';
}

function describeTools(
  tools: readonly string[] | undefined,
  hasMemory: boolean,
): DescriptionField[] {
  if (tools === undefined) {
    return [{ label: 'Tools', value: describeEveryTool(hasMemory) }];
  }

  return tools.length === 0
    ? [{ label: 'Tools', value: 'None' }]
    : [...new Set(tools)].map((tool) => ({ label: 'May use', value: tool }));
}
