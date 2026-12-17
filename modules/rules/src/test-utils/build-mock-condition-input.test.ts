import { expect, test } from 'bun:test';
import { buildMockConditionInput } from './build-mock-condition-input.ts';

test('it builds the condition input of a mail send, with overrides on top', () => {
  expect(buildMockConditionInput({ zone: 'Europe/London' })).toStrictEqual({
    operation: 'mail.send',
    effects: ['mail.send'],
    cause: ['agent.thread'],
    actor: 'assistant',
    args: {},
    contentArgs: new Set(),
    destinations: [],
    atMs: Date.parse('2026-06-01T12:30:00Z'),
    zone: 'Europe/London',
  });
});
