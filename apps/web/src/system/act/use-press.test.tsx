import { expect, test } from 'bun:test';
import type { WireActionResult } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@zgeoff/testing';
import type { PropsWithChildren } from 'react';
import type { PromptEnd } from '../passkeys/types.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { NixieClientContext } from '../utils/nixie-client-context.ts';
import { openPresses } from './open-presses.ts';
import { usePress } from './use-press.ts';

function setupTest(results: { readonly 'reminders.cancel'?: WireActionResult } = {}) {
  const timer = buildStubTimer();
  const stub = buildStubNixie({ 'reminders.cancel': { reminderID: 'reminder-1' } }, results);

  // The browser's sheets, which a test replaces.
  const passkeys: { tap: () => Promise<PromptEnd> } = {
    tap: () => Promise.resolve({ kind: 'cancelled' }),
  };

  const nixie = {
    ...stub.nixie,
    now: timer.now,
    startTimer: timer.startTimer,
    passkeys: {
      ...stub.nixie.passkeys,
      prompts: { ...stub.nixie.passkeys.prompts, tap: () => passkeys.tap() },
    },
  };

  const openScreen = (shown: unknown = 'message-1') =>
    renderHook(() => usePress('reminders.cancel', shown), {
      wrapper: (props: PropsWithChildren) => (
        <NixieClientContext value={nixie}>{props.children}</NixieClientContext>
      ),
    });

  const hook = openScreen();

  return {
    stub,
    timer,
    passkeys,
    openScreen,

    // Moves time to the next try, once the last one failed, and answers how long the pause was.
    advanceToRetry: async () => {
      await waitFor(() => {
        // the next try, and the minute that ends them
        expect(timer.countPending()).toBe(2);
      });

      return timer.advanceToNext();
    },
    readState: () => hook.result.current.state,
    readPress: () => hook.result.current,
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
      const pause = await ctx.advanceToRetry();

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

test('it keeps the ID of a press that a lock kept the answer of', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('reminders.cancel');

  gate.reject(new ORPCError('SESSION_LOCKED'));

  await act(async () => {
    await expect(ctx.press()).rejects.toMatchObject({ code: 'SESSION_LOCKED' });
  });

  ctx.stub.release('reminders.cancel');

  await act(() => ctx.press());

  expect({ sent: ctx.readIDs().length, ids: new Set(ctx.readIDs()).size }).toStrictEqual({
    sent: 2,
    ids: 1,
  });
});

test('it stops after a minute when a request stays open with no answer', async () => {
  const ctx = setupTest();

  ctx.stub.hold('reminders.cancel');

  const open = await act(() => Promise.resolve({ pressed: ctx.press() }));

  act(() => {
    ctx.timer.advance(60_000);
  });

  const ended = await act(() => open.pressed);

  expect({ ended, tries: ctx.stub.calls.length }).toStrictEqual({
    ended: { kind: 'no-answer' },
    tries: 1,
  });
});

test('it keeps the ID of a press with no answer when you leave the screen and come back', async () => {
  const ctx = setupTest({ 'reminders.cancel': { kind: 'stopped', hasBegun: false } });

  await act(() => ctx.press());

  const other = ctx.openScreen();

  await act(() => other.result.current.run({ reminderID: 'reminder-1' }));

  expect(new Set(ctx.readIDs())).toHaveProperty('size', 1);
});

test('it takes a new ID once the page shows something newer than the press with no answer', async () => {
  const ctx = setupTest({ 'reminders.cancel': { kind: 'stopped', hasBegun: false } });

  await act(() => ctx.press());

  const later = ctx.openScreen('message-2');

  await act(() => later.result.current.run({ reminderID: 'reminder-1' }));

  expect(new Set(ctx.readIDs())).toHaveProperty('size', 2);
});

test('it takes a new ID once the page showed a change and then the same again', async () => {
  const ctx = setupTest({ 'reminders.cancel': { kind: 'stopped', hasBegun: false } });

  // a query answers a new value after each change, also one equal to an earlier value
  const before = ctx.openScreen({ holds: [] });

  await act(() => before.result.current.run({ reminderID: 'reminder-1' }));

  const later = ctx.openScreen({ holds: [] });

  await act(() => later.result.current.run({ reminderID: 'reminder-1' }));

  expect(new Set(ctx.readIDs())).toHaveProperty('size', 2);
});

test('it takes a new ID when the page shows something newer while the first press still goes on', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('reminders.cancel');

  const open = await act(() => Promise.resolve({ pressed: ctx.press() }));

  const later = ctx.openScreen('message-2');

  const second = await act(() =>
    Promise.resolve({ pressed: later.result.current.run({ reminderID: 'reminder-1' }) }),
  );

  await act(async () => {
    gate.resolve();

    await Promise.all([open.pressed, second.pressed]);
  });

  expect(new Set(ctx.readIDs())).toHaveProperty('size', 2);
});

test('it takes a new ID 2 minutes after a press got no answer', async () => {
  const ctx = setupTest({ 'reminders.cancel': { kind: 'stopped', hasBegun: false } });

  await act(() => ctx.press());

  ctx.timer.advance(120_000);

  await act(() => ctx.press());

  expect(new Set(ctx.readIDs())).toHaveProperty('size', 2);
});

test('it takes a new ID once another screen had the answer to the same press', async () => {
  const ctx = setupTest({ 'reminders.cancel': { kind: 'stopped', hasBegun: false } });
  const gate = ctx.stub.hold('reminders.cancel');
  const other = ctx.openScreen();

  const lost = await act(() => Promise.resolve({ pressed: ctx.press() }));

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  ctx.stub.release('reminders.cancel');
  ctx.stub.updateValue('reminders.cancel', { reminderID: 'reminder-1' });

  await act(() => other.result.current.run({ reminderID: 'reminder-1' }));

  act(() => {
    ctx.timer.advance(60_000);
  });

  await act(() => lost.pressed);
  await act(() => ctx.press());

  gate.resolve();

  expect({ calls: ctx.stub.calls.length, names: new Set(ctx.readIDs()).size }).toStrictEqual({
    calls: 3,
    names: 2,
  });
});

test('it waits for a tap until you press again, when the browser opens no sheet without a press', async () => {
  const ctx = setupTest();
  const sheets: PromptEnd[] = [{ kind: 'needs-press' }, { kind: 'cancelled' }];

  ctx.stub.updateResult('reminders.cancel', {
    kind: 'needs-tap',
    level: 'recent',
    hasPasskey: true,
  });

  ctx.passkeys.tap = () => Promise.resolve(sheets.shift() ?? { kind: 'cancelled' });

  const open = await act(() => Promise.resolve({ pressed: ctx.press() }));

  await waitFor(() => {
    expect(ctx.readPress().openSheet).toBeFunction();
  });

  const waiting = ctx.readState();

  const ended = await act(() => {
    ctx.readPress().openSheet?.();

    return open.pressed;
  });

  expect({ waiting, ended, state: ctx.readState() }).toStrictEqual({
    waiting: 'waiting-for-tap',
    ended: { kind: 'tap-cancelled' },
    state: 'idle',
  });
});

test('it cancels a tap when the button that would open the sheet leaves the page', async () => {
  const ctx = setupTest();
  const screen = ctx.openScreen();

  ctx.stub.updateResult('reminders.cancel', {
    kind: 'needs-tap',
    level: 'recent',
    hasPasskey: true,
  });

  ctx.passkeys.tap = () => Promise.resolve({ kind: 'needs-press' });

  const open = await act(() =>
    Promise.resolve({ pressed: screen.result.current.run({ reminderID: 'reminder-1' }) }),
  );

  await waitFor(() => {
    expect(screen.result.current.openSheet).toBeFunction();
  });

  screen.unmount();

  const ended = await open.pressed;

  expect(ended).toStrictEqual({ kind: 'tap-cancelled' });
});

test('it sends each press with no ID and keeps none of them, for an answer that nixie keeps no copy of', async () => {
  const stub = buildStubNixie({ 'reminders.cancel': { reminderID: 'reminder-1' } });

  const hook = renderHook(() => usePress('reminders.cancel', null, 'none'), {
    wrapper: (props: PropsWithChildren) => (
      <NixieClientContext value={stub.nixie}>{props.children}</NixieClientContext>
    ),
  });

  await act(() => hook.result.current.run({ reminderID: 'reminder-1' }));

  expect({ calls: stub.calls, open: openPresses.get(stub.nixie) }).toStrictEqual({
    calls: [{ operation: 'reminders.cancel', input: { reminderID: 'reminder-1' } }],
    open: undefined,
  });
});
