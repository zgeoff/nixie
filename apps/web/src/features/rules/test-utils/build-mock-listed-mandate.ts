import type { ListedMandate } from '../types.ts';

// A mandate in force as rules.list-standing answers it.
export function buildMockListedMandate(overrides: Partial<ListedMandate> = {}): ListedMandate {
  return {
    mandate: 'man_4k2',
    proposal: 'que_7h1',
    title: 'Garden invites today',
    state: 'active',
    expiresAtMs: 1_800_003_600_000,
    rules: [{ words: 'Allow calendar.respond.' }],
    ...overrides,
  };
}
