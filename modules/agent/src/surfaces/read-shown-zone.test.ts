import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createSurfaceHost } from '../loop/test-utils/index.ts';
import { readShownZone } from './read-shown-zone.ts';

test.each([
  ["the user's zone when none is asked for", undefined, 'Australia/Sydney'],
  ['the zone that is asked for', 'Europe/Oslo', 'Europe/Oslo'],
])('it reads %s', async (_title, asked, zone) => {
  const testHost = await startTestHost({ features: [] });

  const host = createSurfaceHost({ host: testHost.host, zone: 'Australia/Sydney' });

  const read = await host.read((wired) => readShownZone(host, wired, asked));

  expect(read).toBe(zone);
});
