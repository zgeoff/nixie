import type { RuleDraft } from './types.ts';

export function buildEmptyRuleDraft(): RuleDraft {
  return {
    name: '',
    ruling: 'allow',
    agents: [],
    effects: '',
    places: '',
    partOf: '',
    price: '',
    ends: '',
    checks: [],
    note: '',
    rest: '',
  };
}
