import type { DescriptionField } from '@heynixie/kernel';
import type { AgentsOptions } from '../types.ts';
import { EVERY_TOOL } from './constants.ts';
import { describeLimit } from './describe-limit.ts';
import type { AgentDraft } from './types.ts';

type CardOptions = Pick<AgentsOptions, 'keptAccess'>;

// The settings a card shows, then all that the agent may do: every tool, or each tool asked for on
// a line of its own, and what it does with no tool.
export function describeAgentFields(draft: AgentDraft, options: CardOptions): DescriptionField[] {
  const words = [
    ['Persona', draft.persona],
    ['Instructions', draft.instructions],
    ['Model', draft.model],
  ] as const;

  const settings = words.flatMap(([label, value]) => (value === null ? [] : [{ label, value }]));

  const unasked =
    options.keptAccess === undefined ? [] : [{ label: 'With no tool', value: options.keptAccess }];

  return [
    ...settings,
    { label: 'Memory', value: describeMemory(draft.memory ?? true) },
    ...describeTools(draft.tools),
    describeLimit('accounts', draft.accounts ?? null),
    describeLimit('skills', draft.skills ?? null),
    describeLimit('places', draft.places ?? null),
    ...unasked,
  ];
}

function describeMemory(isOn: boolean): string {
  return isOn ? 'On, and read as each of its turns begins' : 'Off';
}

function describeTools(tools: readonly string[] | undefined): DescriptionField[] {
  if (tools === undefined) {
    return [{ label: 'Tools', value: EVERY_TOOL }];
  }

  return tools.length === 0
    ? [{ label: 'Tools', value: 'None' }]
    : [...new Set(tools)].map((tool) => ({ label: 'May use', value: tool }));
}
