import { expect, test } from 'bun:test';
import { buildTestResource } from './build-test-resource.ts';

function setupTest() {
  const events: string[] = [];

  return {
    events,
    lamp: buildTestResource('lamp', events),
    brokenLamp: buildTestResource('lamp', events, true),
  };
}

test('it records an open and a close in order', async () => {
  const ctx = setupTest();

  await ctx.lamp.open();

  ctx.lamp.close();

  expect(ctx.events).toStrictEqual(['open lamp', 'close lamp']);
});

test('it fails an open it was built to fail and records nothing', () => {
  const ctx = setupTest();

  expect(ctx.brokenLamp.open()).rejects.toThrow('lamp failed to open');
  expect(ctx.events).toStrictEqual([]);
});
