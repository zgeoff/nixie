import type { DescriptionField } from '@heynixie/kernel';
import type { AgentsOptions } from '../types.ts';
import type { AgentDraft } from './types.ts';

type CardOptions = Pick<AgentsOptions, 'keptAccess' | 'keptOperations' | 'memoryOperations'>;

// The settings a card shows, then all that the agent may do: with shared memory, each tool asked for
// on a line of its own, what it does with no tool, and each of the user's rules that holds it back.
export function describeAgentFields(
  draft: AgentDraft,
  options: CardOptions,
  inheritedRules: readonly string[],
): DescriptionField[] {
  const words = [
    ['Persona', draft.persona],
    ['Instructions', draft.instructions],
    ['Model', draft.model],
  ] as const;

  const settings = words.flatMap(([label, value]) => (value === null ? [] : [{ label, value }]));

  const access =
    draft.tools.length === 0
      ? [{ label: 'Tools', value: 'None' }]
      : [...new Set(draft.tools)].map((tool) => ({ label: 'May use', value: tool }));

  const unasked =
    options.keptAccess === undefined ? [] : [{ label: 'With no tool', value: options.keptAccess }];

  const limits = inheritedRules.map((value) => ({ label: 'Also bound by', value }));

  return [
    ...settings,
    { label: 'Shared memory', value: describeMemory(draft.memory, options) },
    ...access,
    ...describeSelections(draft),
    ...unasked,
    ...limits,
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

function describeSelections(draft: AgentDraft): DescriptionField[] {
  return [
    {
      label: 'Accounts',
      value:
        draft.accounts === undefined
          ? 'Connected accounts under the usual rules'
          : draft.accounts.join(', ') || 'None',
    },
    {
      label: 'Skills',
      value: draft.skills === undefined ? 'All enabled skills' : draft.skills.join(', ') || 'None',
    },
    {
      label: 'Places',
      value:
        draft.places === undefined
          ? 'Usual place rules everywhere'
          : draft.places.join(', ') || 'External places need approval or a rule',
    },
  ];
}
