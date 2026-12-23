import { expect, mock, onTestFinished, test } from 'bun:test';
import type { ActAnswerOf } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { buildStubDevice } from '../test-utils/build-stub-device.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { createBrowserLock } from './create-browser-lock.ts';
import type { LockHandlers, LockRefusal } from './types.ts';

function setupTest() {
  const timer = buildStubTimer();
  const device = buildStubDevice();
  const stub = buildStubNixie({ 'devices.lock': null });

  // A sleeping computer's clock goes on while its timers stand still.
  const sleep = { sleptMs: 0 };
  const now = (): number => timer.now() + sleep.sleptMs;

  const openTab = () => {
    const onSessionChanged = mock<() => void>();

    const heard: { handlers: LockHandlers } = {
      handlers: { onLeave: () => {}, onReturn: () => {}, onInput: () => false },
    };

    const lock = createBrowserLock({
      client: stub.nixie.client,
      now,
      startTimer: timer.startTimer,
      storage: device.buildTab(),
      subscribeToEvents: (handlers) => {
        heard.handlers = handlers;

        return () => {};
      },
    });

    onTestFinished(lock.start(onSessionChanged));

    return {
      lock,
      onSessionChanged,
      browser: {
        leave: () => {
          heard.handlers.onLeave();
        },
        return: () => {
          heard.handlers.onReturn();
        },
        input: () => heard.handlers.onInput(),
      },
      begin: async () => {
        const current = await stub.nixie.client.session.current({});

        lock.begin(current.sessionID, current.lock, now());
      },
    };
  };

  const waitForChecks = async (): Promise<void> => {
    await stub.nixie.client.session.current({});
    await stub.nixie.client.session.current({});
  };

  return { timer, device, stub, sleep, openTab, waitForChecks };
}

test('it covers the page once the idle time passes on the clock it is given', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  // nixie's own clock reads something else
  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 1, locksAtMs: 960_000, nowMs: 900_000 });

  await tab.begin();

  ctx.timer.advance(59_999);

  const before = tab.lock.readState();

  ctx.stub.updateLock({ isLocked: true, locksAtMs: null });
  ctx.timer.advance(1);

  expect([before, tab.lock.readState()]).toStrictEqual([
    { kind: 'open', refusal: null },
    { kind: 'locked', isOnItsWay: false },
  ]);
});

test('it covers the page when it comes back online after the idle time passes on the clock it is given', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 1, locksAtMs: 60_000 });

  await tab.begin();

  ctx.sleep.sleptMs = 60_000;

  tab.browser.return();

  expect(tab.lock.readState()).toStrictEqual({ kind: 'locked', isOnItsWay: false });
});

test('it lets a key do nothing when the computer slept past the deadline', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 1, locksAtMs: 60_000 });

  await tab.begin();

  ctx.sleep.sleptMs = 60_000;

  const isSwallowed = tab.browser.input();

  expect({ isSwallowed, state: tab.lock.readState(), inputs: ctx.stub.inputs }).toStrictEqual({
    isSwallowed: true,
    state: { kind: 'locked', isOnItsWay: false },
    inputs: [],
  });
});

test('it covers a page you left, and opens it when you come back before the deadline', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 1, locksAtMs: 60_000 });

  await tab.begin();

  tab.browser.leave();

  const away = tab.lock.readState();

  tab.browser.return();

  expect([away, tab.lock.readState()]).toStrictEqual([
    { kind: 'covered' },
    { kind: 'open', refusal: null },
  ]);
});

test('it locks a page that comes back after the deadline', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 1, locksAtMs: 60_000 });

  await tab.begin();

  tab.browser.leave();

  ctx.sleep.sleptMs = 60_000;

  tab.browser.return();

  expect(tab.lock.readState()).toStrictEqual({ kind: 'locked', isOnItsWay: false });
});

test('it opens again when nixie knows of a later input', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 1, locksAtMs: 60_000 });

  await tab.begin();

  ctx.stub.updateLock({ locksAtMs: 90_000, nowMs: 60_000 });
  ctx.timer.advance(60_000);

  await waitFor(() => {
    expect(tab.lock.readState()).toStrictEqual({ kind: 'open', refusal: null });
  });

  ctx.timer.advance(30_000);

  expect(tab.lock.readState().kind).toBe('locked');
});

test('it stays covered when nixie locks in a moment', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();
  const states: string[] = [];

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 1, locksAtMs: 60_000 });

  await tab.begin();

  tab.lock.subscribe(() => {
    states.push(tab.lock.readState().kind);
  });

  ctx.stub.updateLock({ locksAtMs: 60_900, nowMs: 60_000 });
  ctx.timer.advance(60_000);

  await ctx.waitForChecks();

  ctx.stub.updateLock({ isLocked: true, locksAtMs: null });
  ctx.timer.advance(1000);

  await ctx.waitForChecks();

  expect(states).toStrictEqual(['locked']);
});

test('it locks when the clock was set back, so it can not tell when the deadline comes', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 10, locksAtMs: 600_000 });

  await tab.begin();

  ctx.sleep.sleptMs = -62_000;

  ctx.stub.hold('session.current');
  ctx.timer.advance(1000);

  expect(tab.lock.readState()).toStrictEqual({ kind: 'locked', isOnItsWay: false });
});

test('it takes nixie’s word for the time left after the clock was set back', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 10, locksAtMs: 600_000 });

  await tab.begin();

  ctx.sleep.sleptMs = -120_000;

  ctx.stub.updateLock({ nowMs: 570_000 });
  ctx.timer.advance(1000);

  await waitFor(() => {
    expect(tab.lock.readState().kind).toBe('open');
  });

  ctx.timer.advance(30_000);

  expect(tab.lock.readState().kind).toBe('locked');
});

test('it puts the lock off in every tab when you touch one, and tells nixie every 10 seconds at most', async () => {
  const ctx = setupTest();
  const first = ctx.openTab();
  const second = ctx.openTab();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 1, locksAtMs: 60_000 });

  await first.begin();
  await second.begin();

  ctx.timer.advance(50_000);
  first.browser.input();

  await ctx.waitForChecks();

  ctx.timer.advance(3000);
  first.browser.input();
  first.browser.input();

  await ctx.waitForChecks();

  const early = [...ctx.stub.inputs];

  ctx.timer.advance(7000);

  await ctx.waitForChecks();

  // the first deadline passed as this second input went out
  expect({
    early,
    inputs: ctx.stub.inputs,
    states: [first.lock.readState().kind, second.lock.readState().kind],
  }).toStrictEqual({ early: [1], inputs: [1, 1], states: ['open', 'open'] });
});

test('it sends no input in a browser that never locks itself', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  await tab.begin();

  tab.browser.input();

  await ctx.waitForChecks();

  expect(ctx.stub.inputs).toStrictEqual([]);
});

test('it locks and opens every tab together', async () => {
  const ctx = setupTest();
  const first = ctx.openTab();
  const second = ctx.openTab();

  await first.begin();
  await second.begin();

  ctx.stub.updateLock({ isLocked: true, lockNumber: 1 });
  first.lock.press();

  await waitFor(() => {
    expect([first.lock.readState(), second.lock.readState()]).toStrictEqual([
      { kind: 'locked', isOnItsWay: false },
      { kind: 'locked', isOnItsWay: false },
    ]);
  });

  first.lock.settle(
    { isLocked: false, lockNumber: 2, afterMinutes: null, locksAtMs: null, nowMs: 0 },
    0,
  );

  await waitFor(() => {
    expect([first.lock.readState().kind, second.lock.readState().kind]).toStrictEqual([
      'open',
      'open',
    ]);
  });
});

test('it locks the session when the browser has no storage left', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  await tab.begin();

  ctx.device.refuses.texts = true;

  ctx.stub.updateLock({ isLocked: true, lockNumber: 1 });
  tab.lock.press();

  await waitFor(() => {
    expect(tab.lock.readState()).toStrictEqual({ kind: 'locked', isOnItsWay: false });
  });

  expect(ctx.stub.calls.map((call) => call.operation)).toStrictEqual(['devices.lock']);
});

test('it covers at once when nixie is out of reach, and sends the lock again under one ID', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  await tab.begin();

  const gate = ctx.stub.hold('devices.lock');

  tab.lock.press();

  const pressed = tab.lock.readState();

  gate.reject(new TypeError('Failed to fetch'));

  await waitFor(() => {
    expect(tab.lock.readState()).toStrictEqual({ kind: 'locked', isOnItsWay: true });
  });

  ctx.stub.release('devices.lock');
  ctx.stub.updateLock({ isLocked: true, lockNumber: 1 });

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(tab.lock.readState()).toStrictEqual({ kind: 'locked', isOnItsWay: false });
  });

  const ids = new Set(ctx.stub.calls.map((call) => call.clientActionID));

  expect({ pressed, sent: ctx.stub.calls.length, ids: ids.size }).toStrictEqual({
    pressed: { kind: 'covered' },
    sent: 2,
    ids: 1,
  });
});

test('it drops the page when nixie takes long to answer a lock you pressed', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  await tab.begin();

  ctx.stub.hold('devices.lock');
  tab.lock.press();
  ctx.timer.advance(2000);

  expect(tab.lock.readState()).toStrictEqual({ kind: 'locked', isOnItsWay: true });
});

test('it sends a lock you pressed before a reload, under the ID it had', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  await tab.begin();

  ctx.stub.hold('devices.lock');
  tab.lock.press();

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  const reloaded = ctx.openTab();

  await reloaded.begin();

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(2);
  });

  const ids = new Set(ctx.stub.calls.map((call) => call.clientActionID));

  expect({ ids: ids.size, state: reloaded.lock.readState() }).toStrictEqual({
    ids: 1,
    state: { kind: 'locked', isOnItsWay: true },
  });
});

test.each<[string, ActAnswerOf<'devices.lock'>, LockRefusal]>([
  [
    'there is no passkey to open it with',
    { kind: 'refused', actionID: 'action-1', refusal: { kind: 'no-passkey' } },
    { kind: 'no-passkey' },
  ],
  [
    'a rule refuses it',
    { kind: 'denied', actionID: 'action-1', reason: { text: 'no locks today', credits: [] } },
    { kind: 'other', reason: 'A rule refuses this: no locks today.' },
  ],
])('it opens again and says why when %s', async (_name, answer, refusal) => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  await tab.begin();

  ctx.stub.updateResult('devices.lock', answer);
  tab.lock.press();

  await waitFor(() => {
    expect(tab.lock.readState()).toStrictEqual({ kind: 'open', refusal });
  });

  expect(ctx.device.texts.has('nixie.lock.pending')).toBeFalse();
});

test('it keeps an unlock from an older lock out', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.stub.updateLock({ isLocked: true, lockNumber: 4 });

  await tab.begin();

  tab.lock.settle(
    { isLocked: false, lockNumber: 3, afterMinutes: null, locksAtMs: null, nowMs: 0 },
    0,
  );

  expect(tab.lock.readState()).toStrictEqual({ kind: 'locked', isOnItsWay: false });
});

test('it hands over to the page when the browser signed in anew', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.stub.updateLock({ isLocked: true, lockNumber: 1 });

  await tab.begin();

  ctx.stub.updateSession('session-2');
  tab.lock.check();

  await waitFor(() => {
    expect(tab.onSessionChanged).toHaveBeenCalledOnce();
  });

  expect(tab.lock.readState()).toStrictEqual({ kind: 'open', refusal: null });
});

test('it leaves nothing of the lock in the browser once you sign out', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  await tab.begin();

  ctx.stub.hold('devices.lock');
  tab.lock.press();
  tab.lock.end();

  expect([...ctx.device.texts.keys()]).toStrictEqual([]);
});

test('it covers a page that nixie refused as locked until nixie says that the browser is open', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  await tab.begin();

  const gate = ctx.stub.hold('session.current');

  tab.lock.cover();
  gate.reject(new TypeError('Failed to fetch'));

  await toSettledResult(ctx.waitForChecks());

  const unanswered = tab.lock.readState();

  ctx.stub.release('session.current');

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(tab.lock.readState().kind).toBe('open');
  });

  expect(unanswered).toStrictEqual({ kind: 'covered' });
});

test('it keeps a lock of another tab over an earlier answer that comes late', async () => {
  const ctx = setupTest();
  const first = ctx.openTab();
  const second = ctx.openTab();

  ctx.stub.updateLock({ isLocked: true, lockNumber: 3 });

  await first.begin();

  second.lock.begin(
    'session-1',
    { isLocked: false, lockNumber: 2, afterMinutes: null, locksAtMs: null, nowMs: 0 },
    0,
  );

  expect([first.lock.readState().kind, second.lock.readState().kind]).toStrictEqual([
    'locked',
    'locked',
  ]);
});

test('it stays locked when an answer from before the idle lock comes after it', async () => {
  const ctx = setupTest();
  const first = ctx.openTab();
  const second = ctx.openTab();

  ctx.timer.advance(60_000);
  ctx.stub.updateLock({ isLocked: true, lockNumber: 1, afterMinutes: 1, nowMs: 60_000 });

  await first.begin();

  second.lock.begin(
    'session-1',
    { isLocked: false, lockNumber: 1, afterMinutes: 1, locksAtMs: 60_000, nowMs: 30_000 },
    30_000,
  );

  expect([first.lock.readState().kind, second.lock.readState().kind]).toStrictEqual([
    'locked',
    'locked',
  ]);
});

test('it leaves the lock that another tab pressed on its way once its own was answered', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  await tab.begin();

  const gate = ctx.stub.hold('devices.lock');

  tab.lock.press();

  const other = '{"sessionID":"session-1","clientActionID":"press-2"}';

  ctx.device.texts.set('nixie.lock.pending', other);
  ctx.stub.updateLock({ isLocked: true, lockNumber: 1 });
  gate.resolve();

  await waitFor(() => {
    expect(tab.lock.readState()).toStrictEqual({ kind: 'locked', isOnItsWay: false });
  });

  expect(ctx.device.texts.get('nixie.lock.pending')).toBe(other);
});

test('it sends no input that you gave under an older lock', async () => {
  const ctx = setupTest();
  const tab = ctx.openTab();

  ctx.stub.updateLock({ lockNumber: 1, afterMinutes: 1, locksAtMs: 60_000 });

  await tab.begin();

  tab.browser.input();
  ctx.timer.advance(1000);
  tab.browser.input();

  tab.lock.settle(
    { isLocked: false, lockNumber: 3, afterMinutes: 1, locksAtMs: 60_000, nowMs: 0 },
    ctx.timer.now(),
  );

  ctx.timer.advance(10_000);

  await ctx.waitForChecks();

  expect(ctx.stub.inputs).toHaveLength(1);
});
