import { expect, test } from 'bun:test';
import { pickReadInterval } from './pick-read-interval.ts';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';
import type { ModelsRead } from './types.ts';

function setupTest() {
  const models: ModelsRead = {
    providers: [buildMockProvider()],
    connections: [],
    conversation: { choice: null, waiting: null },
    small: null,
    agentModels: {},
    contextWindows: { conversation: null },
    copies: null,
    issues: [],
  };

  return { models };
}

test.each([
  { title: 'copies that are off', copies: { isOn: false, untilMs: null }, picked: false },
  { title: 'copies that never end', copies: { isOn: true, untilMs: null }, picked: false },
  {
    title: 'copies that end in a minute',
    copies: { isOn: true, untilMs: 160_000 },
    picked: 61_000,
  },
  { title: 'copies that just ended', copies: { isOn: true, untilMs: 99_000 }, picked: 10_000 },
])('it picks when to read again for $title', (row) => {
  const ctx = setupTest();
  const data = { ...ctx.models, copies: row.copies };

  expect(pickReadInterval({ data, dataUpdatedAt: 100_000, errorUpdatedAt: 0 })).toBe(row.picked);
});

test('it reads again soon when the read after the copies ended failed', () => {
  const ctx = setupTest();
  const data = { ...ctx.models, copies: { isOn: true, untilMs: 160_000 } };

  expect(pickReadInterval({ data, dataUpdatedAt: 100_000, errorUpdatedAt: 161_000 })).toBe(10_000);
});

test('it reads again soon while someone signs in', () => {
  const ctx = setupTest();
  const signIn = { state: 'waiting' as const, endsAtMs: 900_000, reason: null };
  const data = { ...ctx.models, connections: [buildMockConnection({ signIn })] };

  expect(pickReadInterval({ data, dataUpdatedAt: 100_000, errorUpdatedAt: 0 })).toBe(10_000);
});

test('it reads nothing again before the first answer', () => {
  expect(pickReadInterval({ data: undefined, dataUpdatedAt: 0, errorUpdatedAt: 0 })).toBe(false);
});
