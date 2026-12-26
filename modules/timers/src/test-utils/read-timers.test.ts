import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { timers } from '../service/timers.ts';
import { readTimers } from './read-timers.ts';

interface BellScope {
  readonly name: string;
  readonly tables: object;
  readonly subjects: never;
}

test('it reads the timers that features set, soonest due first', async () => {
  // A name typed as any string, which the handler's scope asks for.
  const bell = { name: 'bell' };

  const kit = defineFeature<object>()({
    name: bell.name,
    subjects: {},
    migrations: [],
    uses: { due: timers.use<BellScope>({ onDue: () => Promise.resolve() }) },
  });

  const host = await startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [timers.create()],
  });

  await host.host.writePorts(async (wired) => {
    await kit.uses.due.at(wired, { key: 'dusk', dueAtMs: 2000, payload: {} });
    await kit.uses.due.at(wired, { key: 'noon', dueAtMs: 1000, payload: {} });
  });

  const read = await readTimers(host);

  expect(read).toStrictEqual([
    { key: 'bell/noon', dueAtMs: 1000, nextTryAtMs: 1000, attempts: 0, state: 'pending' },
    { key: 'bell/dusk', dueAtMs: 2000, nextTryAtMs: 2000, attempts: 0, state: 'pending' },
  ]);
});
