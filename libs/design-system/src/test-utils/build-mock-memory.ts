import type { RememberedMemory } from '../screens/memory/types.ts';

let made = 0;

export function buildMockMemory(overrides: Partial<RememberedMemory> = {}): RememberedMemory {
  made += 1;

  return {
    id: `mock-${made}`,
    isKept: false,
    isPutAway: false,
    learnedAt: '2026-06-01',
    source: 'told',
    text: 'The fern likes shade.',
    topic: 'Garden',
    usedAt: '2026-11-08',
    ...overrides,
  };
}
