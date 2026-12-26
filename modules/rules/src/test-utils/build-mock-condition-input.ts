import type { ConditionInput } from '../condition/types.ts';

export function buildMockConditionInput(overrides: Partial<ConditionInput> = {}): ConditionInput {
  return {
    operation: 'mail.send',
    effects: ['mail.send'],
    cause: ['agent.thread'],
    actor: 'assistant',
    args: {},
    contentArgs: new Set(),
    destinations: [],
    atMs: Date.parse('2026-06-01T12:30:00Z'),
    zone: 'UTC',
    ...overrides,
  };
}
