import type { ActionRecord } from '../activity/types.ts';

// An action as kernel.activity answers it: one the assistant ran, which a rule allowed.
export function buildMockActionRecord(overrides: Partial<ActionRecord> = {}): ActionRecord {
  return {
    id: 'action-1',
    shortID: 'a1',
    operation: 'garden.water',
    account: null,
    actorID: 'actor-assistant',
    cause: [],
    atMs: 1_800_000_000_000,
    rulings: [],
    reads: [],
    sources: [],
    result: 'done',
    sends: [],
    journal: null,
    ...overrides,
  };
}
