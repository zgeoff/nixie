import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildShed } from './build-shed.ts';

test.each([
  ['shed.look', {}, { kind: 'done', value: { openedAtMs: Date.parse('2027-01-03T22:00:00Z') } }],
  ['shed.open-door', { door: 'back' }, { kind: 'refused', refusal: { lockedBy: 'a bolt' } }],
  ['shed.read-letter', {}, { kind: 'done', value: 'dear gardener', isPrivate: true }],
])('it answers %s', async (operation, input, result) => {
  const host = await startTestHost({ features: [buildShed()] });
  const became = await host.capability().actByName(operation, input);

  expect(became).toMatchObject(result);
});
