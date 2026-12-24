import { expect, test } from 'bun:test';
import { startDeskHost } from '../test-utils/start-desk-host.ts';
import { readWordsZone } from './read-words-zone.ts';

test.each([
  ['the zone you set', () => Promise.resolve('Australia/Sydney'), 'Australia/Sydney'],
  ['UTC when the zone can not be read', () => Promise.reject(new Error('damaged')), 'UTC'],
])('it gives %s', async (_title, readZone, expected) => {
  const desk = await startDeskHost();

  const zone = await desk.testHost.read(desk.rules.feature, (tx) =>
    readWordsZone(readZone, tx.wired),
  );

  expect(zone).toBe(expected);
});
