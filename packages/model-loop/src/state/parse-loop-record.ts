import type { Ref, SqlRow } from '@heynixie/core';
import { isOneOf, isRecord } from '@zgeoff/std';
import { LOOP_KINDS } from '../constants.ts';
import type { CallOutcome, FailureKind, Stop, TurnOutcome } from '../types.ts';
import type { CallRef, LoopRecord, RenewalReason, RequestPurpose } from './types.ts';

const STOPS = ['end', 'calls', 'output_cap', 'refusal'] as const satisfies readonly Stop[];
const PURPOSES = ['turn', 'compaction'] as const satisfies readonly RequestPurpose[];
const RENEWAL_REASONS = ['forget', 'import'] as const satisfies readonly RenewalReason[];

const TURN_OUTCOMES = [
  'finished',
  'interrupted',
  'failed',
  'limit',
] as const satisfies readonly TurnOutcome[];

const CALL_OUTCOMES = [
  'done',
  'held',
  'denied',
  'invalid',
  'failed',
  'stopped',
  'unknown',
  'interrupted',
  'gated',
] as const satisfies readonly CallOutcome[];

const FAILURE_KINDS = [
  'overflow',
  'invalid_request',
  'auth',
  'billing',
  'quota',
  'account',
  'model_not_found',
  'rate_limit',
  'overloaded',
  'server_error',
  'unknown',
] as const satisfies readonly FailureKind[];

// Turns one loop_records row into a record. The open part is the loop's own writing, so a field
// that is missing is a bug, and the parse throws.
export function parseLoopRecord(row: SqlRow): LoopRecord {
  const eventID = getText(row, 'event_id');
  const open: unknown = JSON.parse(getText(row, 'open_json'));

  if (!isRecord(open)) {
    throw new TypeError(`loop record ${eventID} has no open object`);
  }

  const base = {
    seq: getNumber(row, 'seq'),
    eventID,
    atMs: getNumber(row, 'at_ms'),
    erased: getNumber(row, 'erased') === 1,
  };

  const field = (key: string): string => {
    const value = open[key];

    if (typeof value !== 'string') {
      throw new TypeError(`loop record ${eventID} has no ${key}`);
    }

    return value;
  };

  const kind = getText(row, 'kind');

  if (kind === LOOP_KINDS.input && open['wake'] === true) {
    return { ...base, kind: 'input', turnID: field('turnID'), wake: true, key: field('key') };
  }

  if (kind === LOOP_KINDS.input) {
    const [source] = parseRefs([open['source']], eventID);

    if (source === undefined) {
      throw new TypeError(`loop record ${eventID} has no source`);
    }

    return {
      ...base,
      kind: 'input',
      turnID: field('turnID'),
      wake: false,
      messageID: field('messageID'),
      source,
    };
  }

  if (kind === LOOP_KINDS.wake) {
    return { ...base, kind: 'wake', key: field('key') };
  }

  if (kind === LOOP_KINDS.cursor) {
    return { ...base, kind: 'cursor', messageID: field('messageID') };
  }

  if (kind === LOOP_KINDS.context) {
    return {
      ...base,
      kind: 'context',
      turnID: field('turnID'),
      sources: parseRefs(open['sources'], eventID),
    };
  }

  if (kind === LOOP_KINDS.requestStarted) {
    return {
      ...base,
      kind: 'request-started',
      turnID: field('turnID'),
      requestID: field('requestID'),
      purpose: pickLiteral(field('purpose'), PURPOSES, eventID),
    };
  }

  if (kind === LOOP_KINDS.message) {
    const tokens = open['contextTokens'];

    return {
      ...base,
      kind: 'message',
      turnID: field('turnID'),
      requestID: field('requestID'),
      stop: pickLiteral(field('stop'), STOPS, eventID),
      calls: parseCalls(open['calls'], eventID),
      contextTokens: typeof tokens === 'number' ? tokens : null,
      reply: open['reply'] === undefined ? null : (parseRefs([open['reply']], eventID)[0] ?? null),
    };
  }

  if (kind === LOOP_KINDS.callInput) {
    return { ...base, kind: 'call-input', turnID: field('turnID'), callID: field('callID') };
  }

  if (kind === LOOP_KINDS.callStarted) {
    return {
      ...base,
      kind: 'call-started',
      turnID: field('turnID'),
      callID: field('callID'),
      operation: field('operation'),
    };
  }

  if (kind === LOOP_KINDS.callEnded) {
    return {
      ...base,
      kind: 'call-ended',
      turnID: field('turnID'),
      callID: field('callID'),
      outcome: pickLiteral(field('outcome'), CALL_OUTCOMES, eventID),
      sources: open['sources'] === undefined ? [] : parseRefs(open['sources'], eventID),
      holdID: typeof open['holdID'] === 'string' ? open['holdID'] : null,
      isPrivate: open['private'] === true,
      isUntraced: open['untraced'] === true,
      endsTurn: open['endsTurn'] === true,
    };
  }

  if (kind === LOOP_KINDS.requestEnded) {
    const error = open['error'];

    return {
      ...base,
      kind: 'request-ended',
      turnID: field('turnID'),
      requestID: field('requestID'),
      purpose: pickLiteral(field('purpose'), PURPOSES, eventID),
      outcome: pickLiteral(field('outcome'), ['failed', 'interrupted'] as const, eventID),
      error: typeof error === 'string' ? pickLiteral(error, FAILURE_KINDS, eventID) : null,
    };
  }

  if (kind === LOOP_KINDS.turnEnded) {
    return {
      ...base,
      kind: 'turn-ended',
      turnID: field('turnID'),
      outcome: pickLiteral(field('outcome'), TURN_OUTCOMES, eventID),
      silent: open['silent'] === true,
      omitted: open['omitted'] === true,
    };
  }

  if (kind === LOOP_KINDS.compacted) {
    const turnID = open['turnID'];
    const requestID = open['requestID'];

    return {
      ...base,
      kind: 'compacted',
      turnID: typeof turnID === 'string' ? turnID : null,
      requestID: typeof requestID === 'string' ? requestID : null,
      covers: parseRefs(open['covers'], eventID),
      unlinked: open['unlinked'] === true,
    };
  }

  if (kind === LOOP_KINDS.cleared) {
    const forgetSeq = open['forgetSeq'];
    const untracedSummaries = open['untracedSummaries'];

    if (typeof untracedSummaries !== 'number') {
      throw new TypeError(`loop record ${eventID} has no untracedSummaries`);
    }

    return {
      ...base,
      kind: 'cleared',
      reason: pickLiteral(field('reason'), RENEWAL_REASONS, eventID),
      forgetSeq: typeof forgetSeq === 'number' ? forgetSeq : null,
      untracedSummaries,
    };
  }

  if (kind === LOOP_KINDS.renewed) {
    const afterMessageID = open['afterMessageID'];
    const untracedSummaries = open['untracedSummaries'];

    return {
      ...base,
      kind: 'renewed',
      reason: pickLiteral(field('reason'), RENEWAL_REASONS, eventID),
      afterMessageID: typeof afterMessageID === 'string' ? afterMessageID : null,
      sources: parseRefs(open['sources'], eventID),
      untracedSummaries: typeof untracedSummaries === 'number' ? untracedSummaries : 0,
    };
  }

  if (kind === LOOP_KINDS.settled) {
    return {
      ...base,
      kind: 'settled',
      turnID: field('turnID'),
      callID: field('callID'),
      holdID: field('holdID'),
    };
  }

  if (kind === LOOP_KINDS.interrupt) {
    return { ...base, kind: 'interrupt', turnID: field('turnID') };
  }

  throw new TypeError(`loop record ${eventID} has the unknown kind ${kind}`);
}

function getText(row: SqlRow, key: string): string {
  const value = row[key];

  if (typeof value !== 'string') {
    throw new TypeError(`loop_records.${key} is TEXT`);
  }

  return value;
}

function getNumber(row: SqlRow, key: string): number {
  const value = row[key];

  if (typeof value !== 'number') {
    throw new TypeError(`loop_records.${key} is INTEGER`);
  }

  return value;
}

function parseRefs(value: unknown, eventID: string): Ref[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`loop record ${eventID} has no covers`);
  }

  return value.map((ref: unknown) => {
    if (!isRecord(ref) || typeof ref['type'] !== 'string' || typeof ref['id'] !== 'string') {
      throw new TypeError(`loop record ${eventID} has a malformed reference`);
    }

    return { type: ref['type'], id: ref['id'] };
  });
}

function pickLiteral<T extends string>(value: string, allowed: readonly T[], eventID: string): T {
  if (!isOneOf(value, allowed)) {
    throw new TypeError(`loop record ${eventID} holds the unknown value ${value}`);
  }

  return value;
}

function parseCalls(value: unknown, eventID: string): CallRef[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`loop record ${eventID} has no calls`);
  }

  return value.map((call: unknown) => {
    if (!isRecord(call) || typeof call['id'] !== 'string' || typeof call['name'] !== 'string') {
      throw new TypeError(`loop record ${eventID} has a malformed call`);
    }

    return { id: call['id'], name: call['name'] };
  });
}
