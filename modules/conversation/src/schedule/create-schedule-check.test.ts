import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { ReadWired } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createScheduleCheck } from './create-schedule-check.ts';

async function setupTest() {
  const kit = defineFeature()({ name: 'conversation', subjects: {}, migrations: [] });

  const host = await startTestHost({ features: [kit.feature({ operations: {} })] });

  const read: ReadWired = (port) => host.host.readPorts(port);

  return { read };
}

test('it reports each held schedule as an issue that only you can put right', async () => {
  const ctx = await setupTest();

  const check = createScheduleCheck(() =>
    Promise.resolve([
      { scheduleID: 'schedule-a', reason: 'The cataloguer is unavailable.' },
      { scheduleID: 'schedule-b', reason: null },
    ]),
  );

  const report = await check.check(AbortSignal.timeout(1000), ctx.read);

  expect(report).toStrictEqual({
    isReady: false,
    issues: [
      {
        key: 'schedule-a',
        text: 'A scheduled thread is held. The cataloguer is unavailable.',
        needsUser: true,
      },
      { key: 'schedule-b', text: 'A scheduled thread is held.', needsUser: true },
    ],
  });
});

test('it reports ready while no schedule is held', async () => {
  const ctx = await setupTest();

  const check = createScheduleCheck(() => Promise.resolve([]));

  const report = await check.check(AbortSignal.timeout(1000), ctx.read);

  expect(report).toStrictEqual({ isReady: true });
});
