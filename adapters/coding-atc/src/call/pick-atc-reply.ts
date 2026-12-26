import type { Failure } from '../types.ts';
import type { ThrownCall } from './pick-atc-failure.ts';

// A call that atc answered with an error code of its own.
interface FailedCall extends ThrownCall {
  readonly code: string;
}

const RETRYABLE_CODES: ReadonlySet<string> = new Set([
  'target_unavailable',
  'host_unavailable',
  'timeout',
  'too_slow',
  'permission_pending',
  'protocol_mismatch',
]);

// The calls that change a session and take no key.
const UNKEYED_ACTS: ReadonlySet<string> = new Set(['session.submit', 'session.kill']);

// atc types a line in steps, and looks before each one. So an answer with one of these can follow a
// part of the line.
const MID_ACT_CODES: ReadonlySet<string> = new Set([
  'permission_pending',
  'session_dead',
  'timeout',
  'too_slow',
  'internal',
]);

// Whether atc did nothing, or may have done what the call asked.
export function pickATCReply(call: FailedCall): Failure {
  const code = call.code;

  if (code === 'outcome_unknown' || code === 'connection_lost') {
    return { kind: 'unknown', reason: code };
  }

  if (isUnkeyedAct(call.procedure) && MID_ACT_CODES.has(code)) {
    return { kind: 'unknown', reason: code };
  }

  // The gateway gives it too for an answer that it can't read, after the daemon did what was asked.
  if (code === 'internal' && call.isKeyed) {
    return { kind: 'unknown', reason: code };
  }

  if (code === 'daemon_unavailable') {
    return call.isKeyed
      ? { kind: 'unknown', reason: code }
      : { kind: 'refused', canClear: true, reason: code };
  }

  // A spawn that finds no session lost the one that it made.
  if (code === 'no_such_session') {
    return call.procedure === 'session.spawn'
      ? { kind: 'unknown', reason: code }
      : { kind: 'missing' };
  }

  const canClear =
    RETRYABLE_CODES.has(code) || (code === 'host_leased' && call.procedure === 'session.kill');

  return { kind: 'refused', canClear, reason: code };
}

export function isUnkeyedAct(procedure: string): boolean {
  return UNKEYED_ACTS.has(procedure);
}
