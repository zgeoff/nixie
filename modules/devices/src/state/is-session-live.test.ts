import { expect, test } from 'bun:test';
import { SESSION_IDLE_MS } from '../constants.ts';
import { isSessionLive } from './is-session-live.ts';

test.each([
  ['used just now', { revoked_at_ms: null, last_used_at_ms: 1000 }, 1000, true],
  ['idle exactly the limit', { revoked_at_ms: null, last_used_at_ms: 0 }, SESSION_IDLE_MS, true],
  ['idle past the limit', { revoked_at_ms: null, last_used_at_ms: 0 }, SESSION_IDLE_MS + 1, false],
  ['revoked', { revoked_at_ms: 5, last_used_at_ms: 1000 }, 1000, false],
])('it reads a session %s as live: %p', (_name, session, nowMs, live) => {
  expect(isSessionLive(session, nowMs)).toBe(live);
});
