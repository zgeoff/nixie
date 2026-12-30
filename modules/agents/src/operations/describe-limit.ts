import type { DescriptionField } from '@heynixie/kernel';
import type { AgentDraft } from './types.ts';

type Limit = keyof Pick<AgentDraft, 'accounts' | 'skills' | 'places'>;

const LIMIT_WORDS = {
  accounts: { label: 'Accounts', usual: 'Connected accounts under the usual rules', none: 'None' },
  skills: { label: 'Skills', usual: 'All enabled skills', none: 'None' },
  places: {
    label: 'Places',
    usual: 'Usual place rules everywhere',
    none: 'External places need approval or a rule',
  },
} as const;

// What a card says of one limit on an agent, where null sets no limit.
export function describeLimit(limit: Limit, names: readonly string[] | null): DescriptionField {
  const words = LIMIT_WORDS[limit];

  return {
    label: words.label,
    value: names === null ? words.usual : names.join(', ') || words.none,
  };
}
