import { expect, test } from 'bun:test';
import type { SessionRow } from '../types.ts';
import { createSessionWaits } from './create-session-waits.ts';

test('#findClose finds the idle lock of a session whose last wait has read nothing before an earlier one left', () => {
  const waits = createSessionWaits();

  const session: SessionRow = {
    session_id: 'session-1',
    code_id: 'code-1',
    enrolled_event_id: 'event-1',
    token_digest: 'digest-1',
    created_at_ms: 1000,
    last_used_at_ms: 1000,
    revoked_at_ms: null,
    session_kind: 'app',
    issued_on: null,
    renamed_event_id: null,
    lock_number: 1,
    locked_at_ms: null,
    auto_lock_minutes: 1,
    last_input_at_ms: 1000,
  };

  const gone = new AbortController();

  const first = waits.start('session-1', 'locked', gone.signal);

  first.keep(session);
  gone.abort();
  waits.start('session-1', 'locked', new AbortController().signal);
  first.leave();

  expect(waits.findClose('session-1', (kept) => kept === session)).toBe('locked');
});
