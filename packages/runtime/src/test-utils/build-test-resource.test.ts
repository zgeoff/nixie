import { expect, test } from 'bun:test';
import { buildTestResource } from './build-test-resource.ts';

test('it records an open and a close in order', async () => {
  const events: string[] = [];
  const lamp = buildTestResource('lamp', events);

  await lamp.open();

  lamp.close();

  expect(events).toStrictEqual(['open lamp', 'close lamp']);
});

test('it fails an open it was built to fail and records nothing', () => {
  const events: string[] = [];
  const lamp = buildTestResource('lamp', events, true);

  expect(lamp.open()).rejects.toThrow('lamp failed to open');
  expect(events).toStrictEqual([]);
});
