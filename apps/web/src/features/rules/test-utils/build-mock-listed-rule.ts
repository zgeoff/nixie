import type { ListedRule } from '../types.ts';

// A rule in force as rules.list answers it, with an exception, which the form keeps as JSON.
export function buildMockListedRule(overrides: Partial<ListedRule> = {}): ListedRule {
  return {
    rule: 'rul_4k2p',
    item: 'rule-1',
    version: 3,
    state: 'active',
    atMs: 1_800_000_000_000,
    body: {
      name: 'seed orders',
      ruling: 'ask',
      effects: ['wallet.pay'],
      except: [{ actors: ['actor-host'] }],
    },
    issues: [],
    words: { words: 'Ask before wallet.pay.' },
    lastDecidedAtMs: null,
    mandateID: null,
    ...overrides,
  };
}
