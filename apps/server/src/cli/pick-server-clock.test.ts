import { expect, test } from 'bun:test';
import { buildWorkTracker } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { CrashHarness } from '../server/join-crash-harness';
import { pickServerClock } from './pick-server-clock';

test('it picks the clock that main passes when no crash harness runs nixie', () => {
  const clock = createFakeClock();

  expect(pickServerClock({ clock }, 'restore')).toStrictEqual({ clock });
});

test('it picks the crash harness when a harness runs nixie', () => {
  const harness: CrashHarness = {
    link: {
      clock: createFakeClock(),
      workTracker: buildWorkTracker(),
      waitAtFaultPoint: () => Promise.resolve(),
      registerOperation: () => {},
      sendReady: () => {},
    },
    providerURL: 'http://127.0.0.1:9',
    atcURL: null,
    fetchArgv: null,
    googleURL: null,
    googleAPI: null,
    loopGuest: null,
    loopGuestArgv: null,
    stopDescendants: () => {},
  };

  expect(pickServerClock({ harness }, 'restore')).toStrictEqual({ harness });
});

test('it refuses a command that main passes neither a clock nor a harness', () => {
  expect(() => pickServerClock({}, 'restore')).toThrow(
    'the restore command runs with the clock that main passes',
  );
});
