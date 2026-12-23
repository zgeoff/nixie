import type { SubjectRef } from '@heynixie/kernel';
import { isOneOf, isRecord } from '@zgeoff/std';
import type { FailureKind, Stop, TurnOutcome } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { ToolUseOutcome } from '../types.ts';
import type {
  ClearReason,
  LoopRecord,
  LoopTables,
  OpeningReason,
  RenewalReason,
  RequestPurpose,
  ToolUseRef,
} from './types.ts';

const STOPS = ['end', 'tool_uses', 'output_cap', 'refusal'] as const satisfies readonly Stop[];
const PURPOSES = ['turn', 'compaction'] as const satisfies readonly RequestPurpose[];

const RENEWAL_REASONS = [
  'forget',
  'expiry',
  'import',
  'overflow',
  'definitions',
  'model',
] as const satisfies readonly RenewalReason[];

const CLEAR_REASONS = [...RENEWAL_REASONS, 'fresh'] as const satisfies readonly ClearReason[];

const OPENING_REASONS = [
  ...CLEAR_REASONS,
  'first',
  'compaction',
] as const satisfies readonly OpeningReason[];

const TURN_OUTCOMES = [
  'finished',
  'interrupted',
  'failed',
  'limit',
] as const satisfies readonly TurnOutcome[];

const TOOL_USE_OUTCOMES = [
  'done',
  'refused',
  'denied',
  'rejected',
  'asked',
  'withdrawn',
  'expired',
  'sending',
  'sent',
  'invalid',
  'unreachable',
  'revoked',
  'failed',
  'stopped',
  'diverged',
  'gated',
  'interrupted',
  'unknown',
] as const satisfies readonly ToolUseOutcome[];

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
  'sandbox',
  'out_of_memory',
  'unknown',
] as const satisfies readonly FailureKind[];

export type LoopRow = LoopTables['agent_records'];

// Turns one agent_records row into a record. The clear part is the loop's own writing, so a field
// that is missing is a bug, and the parse throws.
export function parseLoopRecord(row: LoopRow): LoopRecord {
  const eventID = row.event_id;
  const open: unknown = JSON.parse(row.clear_json);

  if (!isRecord(open)) {
    throw new TypeError(`loop record ${eventID} has no clear object`);
  }

  const base = { seq: row.seq, eventID, atMs: row.at_ms, erased: row.erased === 1 };

  const field = (key: string): string => {
    const value = open[key];

    if (typeof value !== 'string') {
      throw new TypeError(`loop record ${eventID} has no ${key}`);
    }

    return value;
  };

  const kind = row.kind;

  if (kind === LOOP_KINDS.input && open['wake'] === true) {
    return {
      ...base,
      kind: 'input',
      turnID: field('turnID'),
      wake: true,
      key: field('key'),
      ...(typeof open['scopeID'] === 'string' ? { scopeID: open['scopeID'] } : {}),
    };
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
      sentAtMs: typeof open['sentAtMs'] === 'number' ? open['sentAtMs'] : base.atMs,
      ...(typeof open['shortID'] === 'string' ? { shortID: open['shortID'] } : {}),
      ...(typeof open['messageType'] === 'string' ? { messageType: open['messageType'] } : {}),
      ...(typeof open['sinceTurnMs'] === 'number' ? { sinceTurnMs: open['sinceTurnMs'] } : {}),
      ...(typeof open['sinceOwnerMs'] === 'number' ? { sinceOwnerMs: open['sinceOwnerMs'] } : {}),
      ...(typeof open['scopeID'] === 'string' ? { scopeID: open['scopeID'] } : {}),
      ...(open['marks'] === undefined ? {} : { marks: parseMarks(open['marks'], eventID) }),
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
      marks: parseMarks(open['marks'] ?? [], eventID),
    };
  }

  if (kind === LOOP_KINDS.opened) {
    return {
      ...base,
      kind: 'opened',
      reason: pickLiteral(field('reason'), OPENING_REASONS, eventID),
      digest: field('digest'),
      model: field('model'),
    };
  }

  if (kind === LOOP_KINDS.headsUp) {
    return { ...base, kind: 'heads-up', turnID: field('turnID') };
  }

  if (kind === LOOP_KINDS.requestStarted) {
    return {
      ...base,
      kind: 'request-started',
      turnID: field('turnID'),
      requestID: field('requestID'),
      purpose: pickLiteral(field('purpose'), PURPOSES, eventID),
      ...(open['cutBy'] === undefined ? {} : { cutBy: field('cutBy') }),
      ...(typeof open['contextWindow'] === 'number'
        ? { contextWindow: open['contextWindow'] }
        : {}),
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
      toolUses: parseToolUses(open['toolUses'], eventID),
      contextTokens: typeof tokens === 'number' ? tokens : null,
      reply: open['reply'] === undefined ? null : (parseRefs([open['reply']], eventID)[0] ?? null),
    };
  }

  if (kind === LOOP_KINDS.toolUseInput) {
    return {
      ...base,
      kind: 'tool-use-input',
      turnID: field('turnID'),
      toolUseID: field('toolUseID'),
    };
  }

  if (kind === LOOP_KINDS.toolUseStarted) {
    return {
      ...base,
      kind: 'tool-use-started',
      turnID: field('turnID'),
      toolUseID: field('toolUseID'),
      name: field('name'),
    };
  }

  if (kind === LOOP_KINDS.toolUseEnded) {
    return {
      ...base,
      kind: 'tool-use-ended',
      turnID: field('turnID'),
      toolUseID: field('toolUseID'),
      outcome: pickLiteral(field('outcome'), TOOL_USE_OUTCOMES, eventID),
      sources: open['sources'] === undefined ? [] : parseRefs(open['sources'], eventID),
      marks: parseMarks(open['marks'] ?? [], eventID),
      isPrivate: open['private'] === true,
      isUntraced: open['untraced'] === true,
      endsTurn: open['endsTurn'] === true,
      ...(typeof open['questionShortID'] === 'string'
        ? { questionShortID: open['questionShortID'] }
        : {}),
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
    };
  }

  if (kind === LOOP_KINDS.cleared) {
    return {
      ...base,
      kind: 'cleared',
      reason: pickLiteral(field('reason'), CLEAR_REASONS, eventID),
    };
  }

  if (kind === LOOP_KINDS.renewed) {
    const afterMessageID = open['afterMessageID'];

    return {
      ...base,
      kind: 'renewed',
      reason: pickLiteral(field('reason'), RENEWAL_REASONS, eventID),
      afterMessageID: typeof afterMessageID === 'string' ? afterMessageID : null,
      sources: parseRefs(open['sources'], eventID),
    };
  }

  if (kind === LOOP_KINDS.limited) {
    return { ...base, kind: 'limited', turnID: field('turnID'), requestID: field('requestID') };
  }

  if (kind === LOOP_KINDS.interrupt) {
    return { ...base, kind: 'interrupt', turnID: field('turnID') };
  }

  if (kind === LOOP_KINDS.news) {
    const outageToMs = open['outageToMs'];

    return {
      ...base,
      kind: 'news',
      turnID: field('turnID'),
      version: field('version'),
      persona: field('persona'),
      outageToMs: typeof outageToMs === 'number' ? outageToMs : null,
    };
  }

  if (kind === LOOP_KINDS.taskState) {
    return { ...base, kind: 'task-state', turnID: field('turnID') };
  }

  throw new TypeError(`loop record ${eventID} has the unknown kind ${kind}`);
}

function parseRefs(value: unknown, eventID: string): SubjectRef[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`loop record ${eventID} has no references`);
  }

  return value.map((ref: unknown) => {
    if (!isRecord(ref) || typeof ref['type'] !== 'string' || typeof ref['id'] !== 'string') {
      throw new TypeError(`loop record ${eventID} has a malformed reference`);
    }

    return { type: ref['type'], id: ref['id'] };
  });
}

function parseMarks(value: unknown, eventID: string): string[] {
  if (!Array.isArray(value) || !value.every((mark: unknown) => typeof mark === 'string')) {
    throw new TypeError(`loop record ${eventID} has malformed marks`);
  }

  return value;
}

function pickLiteral<T extends string>(value: string, allowed: readonly T[], eventID: string): T {
  if (!isOneOf(value, allowed)) {
    throw new TypeError(`loop record ${eventID} holds the unknown value ${value}`);
  }

  return value;
}

function parseToolUses(value: unknown, eventID: string): ToolUseRef[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`loop record ${eventID} has no tool uses`);
  }

  return value.map((ref: unknown) => {
    if (!isRecord(ref) || typeof ref['id'] !== 'string' || typeof ref['name'] !== 'string') {
      throw new TypeError(`loop record ${eventID} has a malformed tool use`);
    }

    return { id: ref['id'], name: ref['name'] };
  });
}
