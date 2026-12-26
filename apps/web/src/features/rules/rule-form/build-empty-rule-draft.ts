import type { RuleDraft } from './types.ts';

export function buildEmptyRuleDraft(): RuleDraft {
  return {
    name: '',
    ruling: 'allow',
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
