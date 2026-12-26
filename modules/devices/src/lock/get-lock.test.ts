import { expect, test } from 'bun:test';
import { getLock } from './get-lock.ts';

test.each([
  {
    title: 'open, with no time, when it never locks itself',
    given: { minutes: null, lockedAtMs: null, seenAtMs: null, nowMs: 9_000_000 },
    lock: { by: 'open', locksAtMs: null },
  },
  {
    title: 'open until its idle time has passed',
    given: { minutes: 10, lockedAtMs: null, seenAtMs: null, nowMs: 700_000 - 1 },
    lock: { by: 'open', locksAtMs: 700_000 },
  },
  {
    title: 'locked by itself at the moment that its idle time has passed',
    given: { minutes: 10, lockedAtMs: null, seenAtMs: null, nowMs: 700_000 },
    lock: { by: 'idle', locksAtMs: null },
  },
  {
    title: 'open for longer after a later input than the stored one',
    given: { minutes: 10, lockedAtMs: null, seenAtMs: 150_000, nowMs: 700_000 },
    lock: { by: 'open', locksAtMs: 750_000 },
  },
  {
    title: 'locked by the user, however long ago it was touched',
    given: { minutes: 10, lockedAtMs: 100_000, seenAtMs: null, nowMs: 9_000_000 },
    lock: { by: 'by-user', locksAtMs: null },
  },
  {
    title: 'locked when the clock went back, so nothing says how long it was idle',
    given: { minutes: 10, lockedAtMs: null, seenAtMs: null, nowMs: 39_999 },
    lock: { by: 'idle', locksAtMs: null },
  },
  {
    title: 'open when the clock was corrected by less than a minute',
    given: { minutes: 10, lockedAtMs: null, seenAtMs: null, nowMs: 40_000 },
    lock: { by: 'open', locksAtMs: 700_000 },
  },
])('it finds a browser $title', (row) => {
  const session = {
    lock_number: 3,
    locked_at_ms: row.given.lockedAtMs,
    auto_lock_minutes: row.given.minutes,
    last_input_at_ms: 100_000,
  };

  expect(getLock(session, row.given.seenAtMs, row.given.nowMs)).toMatchObject({
    ...row.lock,
    lockNumber: 3,
    afterMinutes: row.given.minutes,
  });
});
