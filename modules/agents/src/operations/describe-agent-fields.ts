import type { DescriptionField } from '@heynixie/kernel';
import type { AgentDraft } from './types.ts';

// The settings a card shows, then each tool asked for on a line of its own, then each of the user's
// rules that will hold the agent back.
export function describeAgentFields(
  draft: AgentDraft,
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

  const limits = inheritedRules.map((value) => ({ label: 'Also bound by', value }));

  return [
    ...settings,
    { label: 'Shared memory', value: draft.memory ? 'On' : 'Off' },
    ...access,
    ...limits,
  ];
}
