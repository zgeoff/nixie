import { expect, test } from 'bun:test';
import type { WireActionResult } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@zgeoff/testing';
import type { PropsWithChildren } from 'react';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { usePress } from './use-press.ts';

function setupTest(results: { readonly 'reminders.cancel'?: WireActionResult } = {}) {
  const timer = buildStubTimer();
  const stub = buildStubNixie({ 'reminders.cancel': { kind: 'cancelled' } }, results);
  const nixie = { ...stub.nixie, now: timer.now, startTimer: timer.startTimer };

  const hook = renderHook(() => usePress('reminders.cancel'), {
    wrapper: (props: PropsWithChildren) => (
      <NixieClientContext value={nixie}>{props.children}</NixieClientContext>
    ),
  });

  return {
    stub,
    timer,
    readState: () => hook.result.current.state,
    press: (reminderID = 'reminder-1') => hook.result.current.run({ reminderID }),

    // Each ID the presses went out with, in order.
    readIDs: () => stub.calls.map((call) => call.clientActionID),
  };
}

test('it gives a second press an ID of its own once nixie answered the first', async () => {
  const ctx = setupTest();

  await act(() => ctx.press());
  await act(() => ctx.press());

  expect(new Set(ctx.readIDs())).toHaveProperty('size', 2);
});

test('it sends two presses made before nixie answers under one ID', async () => {
  const ctx = setupTest();

  await act(() => Promise.all([ctx.press(), ctx.press()]));

  const ids = ctx.readIDs();

  expect(ids).toStrictEqual([expect.toBeString(), ids[0]]);
});

test('it sends a press again under its ID after no answer, and says that it does', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('reminders.cancel');

  // held in an object, because act would wait for the press itself
  const open = await act(() => Promise.resolve({ pressed: ctx.press() }));

  gate.reject(new TypeError('Failed to fetch'));

  await waitFor(() => {
    expect(ctx.readState()).toBe('retrying');
  });

  ctx.stub.release('reminders.cancel');

  await act(async () => {
    await ctx.timer.advanceToNext();

    await open.pressed;
  });

  const ids = ctx.readIDs();

  expect({ ids, state: ctx.readState() }).toStrictEqual({
    ids: [expect.toBeString(), ids[0]],
    state: 'idle',
  });
});

test('it stops trying after a minute with no answer, and sends the next press under the same ID', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('reminders.cancel');

  gate.reject(new TypeError('Failed to fetch'));

  // held in an object, because act would wait for the press itself
  const open = await act(() => Promise.resolve({ pressed: ctx.press() }));

  const pauses = await act(async () => {
    const waited = [];

    for (let tries = 0; tries < 5; tries += 1) {
      const pause = await ctx.timer.advanceToNext();

      waited.push(pause);
    }

    return waited;
  });

  const ended = await act(() => open.pressed);

  ctx.stub.release('reminders.cancel');

  await act(() => ctx.press());

  expect({ ended, pauses, names: new Set(ctx.readIDs()).size }).toStrictEqual({
    ended: { kind: 'no-answer' },
    pauses: [1000, 2000, 4000, 8000, 16_000],
    names: 1,
  });
});

test('it takes a new ID when the input changed after a press that got no answer', async () => {
  const ctx = setupTest({ 'reminders.cancel': { kind: 'stopped', hasBegun: false } });

  await act(() => ctx.press('reminder-1'));
  await act(() => ctx.press('reminder-2'));

  expect(new Set(ctx.readIDs())).toHaveProperty('size', 2);
});

test.each([
  { name: 'keeps', when: 'before the action began', hasBegun: false, ids: 1 },
  { name: 'drops', when: 'partway', hasBegun: true, ids: 2 },
])('it $name the ID when nixie stopped $when', async (row) => {
  const ctx = setupTest({ 'reminders.cancel': { kind: 'stopped', hasBegun: row.hasBegun } });

  await act(() => ctx.press());
  await act(() => ctx.press());

  expect(new Set(ctx.readIDs())).toHaveProperty('size', row.ids);
});

test('it throws a refusal of the session at once, and starts no other try', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('reminders.cancel');

  gate.reject(new ORPCError('UNAUTHORIZED'));

  await act(async () => {
    await expect(ctx.press()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  expect(ctx.timer.countPending()).toBe(0);
});
