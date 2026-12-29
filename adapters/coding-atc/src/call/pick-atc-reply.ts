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
const UNKEYED_ACTS: ReadonlySet<string> = new Set([
  'session.submit',
  'session.kill',
  'session.choose',
]);

// atc types a line in steps, and looks before each one. So an answer with one of these can follow a
// part of the line.
const MID_ACT_CODES: ReadonlySet<string> = new Set([
  'session_dead',
  'timeout',
  'too_slow',
  'internal',
]);

// Whether atc did nothing, or may have done what the call asked.
export function pickATCReply(call: FailedCall): Failure {
  const code = call.code;

  if (code === 'permission_pending' && call.procedure === 'session.submit') {
    return {
      kind: 'refused',
      canClear: false,
      reason: 'The session shows a permission prompt. Read it and pick with coding_choose',
    };
  }

  if (code === 'unsupported' && call.procedure === 'session.menu') {
    return {
      kind: 'refused',
      canClear: false,
      reason: "nixie can't read this agent's menus. Write to it with coding_steer",
    };
  }

  if (
    call.procedure === 'session.choose' &&
    (code === 'menu_changed' || code === 'menu_label_mismatch' || code === 'menu_busy')
  ) {
    return {
      kind: 'refused',
      canClear: false,
      reason: 'Read the menu again with coding_choose before picking',
    };
  }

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
