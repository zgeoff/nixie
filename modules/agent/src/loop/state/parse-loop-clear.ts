import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { FailureKind, Stop, TurnOutcome } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { ToolUseOutcome } from '../types.ts';
import { FILE_SELECTION_SCHEMA } from './file-selection-schema.ts';
import { KEPT_FILES_SCHEMA } from './kept-files-schema.ts';
import type {
  ClearReason,
  CompactionCause,
  LoopRecord,
  OpeningReason,
  RecordBase,
  RenewalReason,
  RequestCut,
  RequestPurpose,
} from './types.ts';

const STOPS = ['end', 'tool_uses', 'output_cap', 'refusal'] as const satisfies readonly Stop[];
const PURPOSES = ['turn', 'compaction'] as const satisfies readonly RequestPurpose[];
const COMPACTION_CAUSES = ['threshold'] as const satisfies readonly CompactionCause[];
const REQUEST_CUTS = ['restart', 'forget', 'user'] as const satisfies readonly RequestCut[];

const RENEWAL_REASONS = [
  'forget',
  'expiry',
  'import',
  'overflow',
  'compaction-failed',
  'output-cap',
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

export const TOOL_USE_OUTCOMES = [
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
  'over-limit',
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
  'not_allowed',
  'unknown',
] as const satisfies readonly FailureKind[];

const subjectRef = z.object({ type: z.string(), id: z.string() });
const shownItems = z.array(z.string());
const zone = z.string();
const turn = z.object({ turnID: z.string() });
const zonedTurn = z.object({ turnID: z.string(), zone });
const request = z.object({ turnID: z.string(), requestID: z.string() });
const queuedWake = z.object({ key: z.string() });
const cursor = z.object({ messageID: z.string() });

const context = z.object({
  sourceRefs: z.array(subjectRef).exactOptional(),
  turnID: z.string(),
  shownItems,
  zone,
  afterRequestID: z.string().exactOptional(),
});

const opened = z.object({
  sourceRefs: z.array(subjectRef).exactOptional(),
  reason: z.enum(OPENING_REASONS),
  digest: z.string(),
  model: z.string(),
  provider: z.string(),
  carried: z.array(z.string()),
  zone,
});

const choice = z.object({
  provider: z.string(),
  model: z.string(),
  effort: z.string(),
  cacheFor: z.enum(['minutes', 'hour']).exactOptional(),
  upstream: z.string().exactOptional(),
});

const selection = z.object({
  openingID: z.string(),
  seenSeq: z.number(),
  recentFromSeq: z.number().nullable(),
  pictures: z.array(z.string()),
  liveResults: z.array(z.string()).exactOptional(),
  files: FILE_SELECTION_SCHEMA.nullable().exactOptional(),
  version: z.string(),
});

const requestStarted = z.object({
  turnID: z.string(),
  requestID: z.string(),
  purpose: z.enum(PURPOSES),
  cutBy: z.string().exactOptional(),
  isFull: z.literal(true).exactOptional(),
  contextWindow: z.number(),
  choice,
  selection: selection.exactOptional(),
});

const toolUseRef = z.object({ id: z.string(), name: z.string() });

const message = z.object({
  turnID: z.string(),
  requestID: z.string(),
  stop: z.enum(STOPS),
  toolUses: z.array(toolUseRef),
  contextTokens: z.number().nullable().default(null),
  reply: subjectRef.nullable().default(null),
});

const toolUseInput = z.object({ turnID: z.string(), toolUseID: z.string() });
const toolUseStarted = z.object({ turnID: z.string(), toolUseID: z.string(), name: z.string() });

const toolUseEnded = z.object({
  turnID: z.string(),
  toolUseID: z.string(),
  outcome: z.enum(TOOL_USE_OUTCOMES),
  shownItems: shownItems.default([]),
  loads: z.array(z.string()).default([]),
  endsTurn: z.boolean().default(false),
  questionShortID: z.string().exactOptional(),
  hasChanged: z.boolean().default(false),
  actionID: z.string().exactOptional(),
  pictures: KEPT_FILES_SCHEMA.shape.pictures,
});

const requestEnded = z.object({
  stop: z.enum(STOPS).exactOptional(),
  turnID: z.string(),
  requestID: z.string(),
  purpose: z.enum(PURPOSES),
  outcome: z.enum(['failed', 'interrupted']),
  error: z.enum(FAILURE_KINDS).nullable().default(null),
  cutBy: z.enum(REQUEST_CUTS).exactOptional(),
  retryAtMs: z.number().exactOptional(),
});

const turnEnded = z.object({
  turnID: z.string(),
  outcome: z.enum(TURN_OUTCOMES),
  reason: z.string().exactOptional(),
  silent: z.boolean().default(false),
  omitted: z.boolean().default(false),
});

// Older summaries can lack a turn, a request and a zone.
const compacted = z
  .object({
    turnID: z.string().nullable(),
    requestID: z.string().nullable(),
    zone: zone.nullable(),
    cause: z.enum(COMPACTION_CAUSES).exactOptional(),
    tokensBefore: z.number().exactOptional(),
  })
  .refine((summary) => summary.zone !== null || summary.turnID === null, { path: ['zone'] });

const cleared = z.object({ reason: z.enum(CLEAR_REASONS) });

const renewed = z.object({
  sourceRefs: z.array(subjectRef).exactOptional(),
  fileIDs: z.array(z.string()).exactOptional(),
  reason: z.enum(RENEWAL_REASONS),
  afterMessageID: z.string().nullable(),
  zone,
});

const news = z.object({
  turnID: z.string(),
  version: z.string(),
  personaFingerprint: z.string().nullable().default(null),
  outageToMs: z.number().nullable().default(null),
  zone,
  restoredCopyID: z.string().nullable().default(null),
});

interface LoopEvent {
  readonly kind: string;
  readonly clear: unknown;
}

type WithoutBase<T> = T extends unknown ? Omit<T, keyof RecordBase> : never;

// What a transcript event keeps in the clear: a record, apart from its place in the log.
export type LoopClear = WithoutBase<LoopRecord>;

// The one reader of what each transcript event keeps in the clear. It throws UnreadableEventError for
// one that doesn't fit.
export function parseLoopClear(event: LoopEvent): LoopClear {
  const clear = event.clear;

  return match(event.kind)
    .returnType<LoopClear>()
    .with(LOOP_KINDS.input, (kind) => parseInput(kind, event))
    .with(LOOP_KINDS.wake, (kind) => ({ kind: 'wake', ...parseStored(kind, queuedWake, clear) }))
    .with(LOOP_KINDS.cursor, (kind) => ({ kind: 'cursor', ...parseStored(kind, cursor, clear) }))
    .with(LOOP_KINDS.context, (kind) => ({ kind: 'context', ...parseStored(kind, context, clear) }))
    .with(LOOP_KINDS.opened, (kind) => ({ kind: 'opened', ...parseStored(kind, opened, clear) }))
    .with(LOOP_KINDS.headsUp, (kind) => ({
      kind: 'heads-up',
      ...parseStored(kind, zonedTurn, clear),
    }))
    .with(LOOP_KINDS.requestStarted, (kind) => ({
      kind: 'request-started',
      ...parseStored(kind, requestStarted, clear),
    }))
    .with(LOOP_KINDS.message, (kind) => ({ kind: 'message', ...parseStored(kind, message, clear) }))
    .with(LOOP_KINDS.toolUseInput, (kind) => ({
      kind: 'tool-use-input',
      ...parseStored(kind, toolUseInput, clear),
    }))
    .with(LOOP_KINDS.toolUseStarted, (kind) => ({
      kind: 'tool-use-started',
      ...parseStored(kind, toolUseStarted, clear),
    }))
    .with(LOOP_KINDS.toolUseEnded, (kind) => ({
      kind: 'tool-use-ended',
      ...parseStored(kind, toolUseEnded, clear),
    }))
    .with(LOOP_KINDS.requestEnded, (kind) => ({
      kind: 'request-ended',
      ...parseStored(kind, requestEnded, clear),
    }))
    .with(LOOP_KINDS.turnEnded, (kind) => ({
      kind: 'turn-ended',
      ...parseStored(kind, turnEnded, clear),
    }))
    .with(LOOP_KINDS.compacted, (kind) => ({
      kind: 'compacted',
      ...parseStored(kind, compacted, clear),
    }))
    .with(LOOP_KINDS.cleared, (kind) => ({ kind: 'cleared', ...parseStored(kind, cleared, clear) }))
    .with(LOOP_KINDS.renewed, (kind) => ({ kind: 'renewed', ...parseStored(kind, renewed, clear) }))
    .with(LOOP_KINDS.limited, (kind) => ({ kind: 'limited', ...parseStored(kind, request, clear) }))
    .with(LOOP_KINDS.interrupt, (kind) => ({
      kind: 'interrupt',
      ...parseStored(kind, turn.extend({ post: subjectRef.exactOptional() }), clear),
    }))
    .with(LOOP_KINDS.news, (kind) => ({ kind: 'news', ...parseStored(kind, news, clear) }))
    .with(LOOP_KINDS.taskState, (kind) => ({
      kind: 'task-state',
      ...parseStored(kind, zonedTurn, clear),
    }))
    .otherwise((kind) => {
      throw new Error(`${kind} is not a transcript event kind`);
    });
}

// An input that a queued wake opened its turn with says so.
const inputKind = z.object({ wake: z.boolean().optional() });

const audience = {
  audienceMembershipIDs: z.array(z.string()).exactOptional(),
  audienceAgentIDs: z.array(z.string()).exactOptional(),
  membershipVersion: z.number().exactOptional(),
};

const wakeInput = z.object({
  ...audience,
  turnID: z.string(),
  key: z.string(),
  scopeID: z.string().exactOptional(),
});

const messageInput = z.object({
  ...audience,
  turnID: z.string(),
  messageID: z.string(),
  source: subjectRef,
  sentAtMs: z.number(),
  shortID: z.string().exactOptional(),
  messageType: z.string().exactOptional(),
  sinceTurnMs: z.number().exactOptional(),
  sinceOwnerMs: z.number().exactOptional(),
  scopeID: z.string().exactOptional(),
  shownItems: shownItems.exactOptional(),
  ...KEPT_FILES_SCHEMA.shape,
  zone,
  wokeAtMs: z.number().exactOptional(),
  endsBatch: z.literal(true).exactOptional(),
});

function parseInput(kind: typeof LOOP_KINDS.input, event: LoopEvent): LoopClear {
  if (parseStored(kind, inputKind, event.clear).wake === true) {
    return { kind: 'input', wake: true, ...parseStored(kind, wakeInput, event.clear) };
  }

  return { kind: 'input', wake: false, ...parseStored(kind, messageInput, event.clear) };
}
