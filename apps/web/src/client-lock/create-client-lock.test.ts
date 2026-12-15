import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildBrowserClient } from '../client/build-browser-client';
import { createFullSession } from '../test-utils/create-full-session';
import { store } from '../test-utils/mocks/store';
import { sendTestRequest } from '../test-utils/send-test-request';
import { createClientLock } from './create-client-lock';

async function setupTest() {
  const session = await createFullSession();

  await store.sessions.update(session, {
    data(draft) {
      draft.idleMs = 60_000;
      draft.idleUntilMs = Date.now() + 60_000;
    },
  });

  const client = buildBrowserClient(sendTestRequest);
  const clock = createFakeClock({ startMs: 1_900_000_000_000 });
  const covers: string[] = [];

  const lock = createClientLock({
    clock,
    sessions: client.sessions,
    onCover: () => {
      covers.push('cover');
    },
    onReopen: () => Promise.resolve(),
  });

  const stop = lock.start();

  onTestFinished(stop);

  await waitFor(() => {
    expect(lock.getSnapshot().phase).toBe('open');
  });

  return { clock, covers, stop };
}

test('it covers the page once the idle time passes on the clock it is given', async () => {
  const ctx = await setupTest();

  expect(ctx.covers).toStrictEqual([]);
  expect(ctx.clock.readNextDueMs()).toBeWithin(ctx.clock.now() + 59_000, ctx.clock.now() + 60_001);

  ctx.clock.advance(60_001);

  expect(ctx.covers).toStrictEqual(['cover']);
});

test('it stops the timer of the clock it is given when it stops', async () => {
  const ctx = await setupTest();

  expect(ctx.clock.countPending()).toBe(1);

  ctx.stop();

  expect(ctx.clock.countPending()).toBe(0);
});
