import { createHmac } from 'node:crypto';
import type { LogRecord } from './log-store.ts';
import { toolDeclarations } from './tool-declarations.ts';

// A message as the loop package and the provider package take it. The host builds these from
// records and never keeps one in memory between steps.
export type InputMessage = Record<string, unknown> & { readonly role: string };

export interface StoredCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: unknown;
}

export interface StoredOutcome {
  readonly text: string;
  readonly isError: boolean;
}

export interface CallState {
  readonly key: string;
  readonly call: StoredCall;
  readonly replay: 'safe' | 'never';
  readonly hasIntent: boolean;
  readonly outcome: StoredOutcome | null;
}

// What the host does next, read from the records alone.
export type TurnState =
  | { readonly kind: 'done' }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'needs_step_commit'; readonly assistantSeq: number; readonly isFinal: boolean }
  | { readonly kind: 'open_round'; readonly assistantSeq: number; readonly calls: readonly CallState[] }
  | {
      readonly kind: 'needs_model';
      readonly step: number;
      readonly openRequestSeq: number | null;
      readonly interruptionsInARow: number;
      readonly failedAttempts: number;
      readonly retryAtMs: number | null;
    };

const erasedText = '[erased]';

// Builds the model input from records. Equal records give equal messages, and more records give
// the same messages with more after them, because every value comes from a record: no clock, no
// random ID and no in-memory state. A compaction record replaces everything up to its cut with
// its summary, and an erased record keeps its place and loses its text.
export function buildInput(records: readonly LogRecord[]): InputMessage[] {
  const compaction = records.findLast((record) => record.kind === 'compaction');
  const cutSeq = compaction === undefined ? 0 : (compaction.body as { cutSeq: number }).cutSeq;
  const messages: InputMessage[] = [];
  let hasSummary = compaction === undefined;

  for (const record of records) {
    if (record.kind === 'system') {
      messages.push(record.body as InputMessage);
      continue;
    }

    if (record.seq <= cutSeq) {
      continue;
    }

    if (!hasSummary && compaction !== undefined) {
      hasSummary = true;
      messages.push({
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Summary of the conversation so far:\n${(compaction.body as { summary: string }).summary}`,
          },
        ],
        timestamp: compaction.atMs,
      });
    }

    if (record.kind === 'user') {
      const body = record.body as { text?: string; erased?: boolean };
      messages.push({
        role: 'user',
        content: [{ type: 'text', text: body.erased === true ? erasedText : (body.text ?? '') }],
        timestamp: record.atMs,
      });
    } else if (record.kind === 'assistant') {
      messages.push(...buildRound(records, record));
    }
  }

  return messages;
}

function buildRound(records: readonly LogRecord[], assistant: LogRecord): InputMessage[] {
  if ((assistant.body as { erased?: boolean }).erased === true) {
    return [{ role: 'user', content: [{ type: 'text', text: erasedText }], timestamp: assistant.atMs }];
  }

  const results = collectCallStates(records, assistant).map((state): InputMessage => {
    if (state.outcome === null) {
      throw new Error(`call ${state.key} has no outcome: settle the round before you build an input`);
    }

    const outcome = records.find((record) => record.kind === 'tool_outcome' && record.key === state.key);

    return {
      role: 'toolResult',
      toolCallId: state.call.id,
      toolName: state.call.name,
      content: [{ type: 'text', text: state.outcome.text }],
      isError: state.outcome.isError,
      timestamp: outcome?.atMs ?? assistant.atMs,
    };
  });

  return [assistant.body as InputMessage, ...results];
}

export function collectCallStates(records: readonly LogRecord[], assistant: LogRecord): CallState[] {
  return collectCalls(assistant).map((call, index) => {
    const key = buildCallKey(assistant.seq, index);
    const outcome = records.find((record) => record.kind === 'tool_outcome' && record.key === key);

    return {
      key,
      call,
      replay: toolDeclarations.find((tool) => tool.name === call.name)?.replay ?? 'never',
      hasIntent: records.some((record) => record.kind === 'tool_intent' && record.key === key),
      outcome: outcome === undefined ? null : (outcome.body as StoredOutcome),
    };
  });
}

export function collectCalls(record: LogRecord): StoredCall[] {
  const content = (record.body as { content?: unknown[] }).content ?? [];

  return content.filter((block) => (block as { type?: string }).type === 'toolCall') as StoredCall[];
}

// The key of one tool call: the stored assistant message's record number and the call's place in
// that message. 2 calls of one message never share a place, so they never share a key, even when
// a provider gives them one ID.
export function buildCallKey(assistantSeq: number, callIndex: number): string {
  return `${assistantSeq}:${callIndex}`;
}

export function pickTurnState(records: readonly LogRecord[]): TurnState {
  const failure = records.findLast((record) => record.kind === 'turn_failed');
  const lastUser = records.findLast((record) => record.kind === 'user');

  if (failure !== undefined && failure.seq > (lastUser?.seq ?? 0)) {
    return { kind: 'failed', reason: (failure.body as { reason: string }).reason };
  }

  const lastCommit = records.findLast((record) => record.kind === 'step_commit');
  const lastAssistant = records.findLast((record) => record.kind === 'assistant');
  const commitSeq = lastCommit?.seq ?? 0;

  if (lastAssistant !== undefined && lastAssistant.seq > commitSeq) {
    const calls = collectCallStates(records, lastAssistant);

    if (calls.some((call) => call.outcome === null)) {
      return { kind: 'open_round', assistantSeq: lastAssistant.seq, calls };
    }

    return { kind: 'needs_step_commit', assistantSeq: lastAssistant.seq, isFinal: calls.length === 0 };
  }

  const isFinal = lastCommit !== undefined && (lastCommit.body as { isFinal: boolean }).isFinal;

  if (isFinal && (lastUser?.seq ?? 0) < commitSeq) {
    return { kind: 'done' };
  }

  const sinceCommit = records.filter((record) => record.seq > commitSeq);
  const lastStarted = sinceCommit.findLast((record) => record.kind === 'request_started');
  const isSettled =
    lastStarted === undefined ||
    sinceCommit.some(
      (record) =>
        record.seq > lastStarted.seq &&
        ['request_failed', 'request_interrupted', 'request_aborted', 'compaction'].includes(record.kind),
    );
  const lastFailed = sinceCommit.findLast((record) => record.kind === 'request_failed');

  return {
    kind: 'needs_model',
    step: records.filter((record) => record.kind === 'step_commit').length + 1,
    openRequestSeq: isSettled ? null : (lastStarted?.seq ?? null),
    interruptionsInARow: sinceCommit.filter((record) => record.kind === 'request_interrupted').length,
    failedAttempts: sinceCommit.filter((record) => record.kind === 'request_failed').length,
    retryAtMs: lastFailed === undefined ? null : (lastFailed.body as { retryAtMs: number }).retryAtMs,
  };
}

// JSON with every object's keys in sorted order, so 2 processes write the same bytes.
export function serializeInput(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (inner === null || typeof inner !== 'object' || Array.isArray(inner)) {
      return inner;
    }

    return Object.fromEntries(Object.entries(inner).sort(([left], [right]) => (left < right ? -1 : 1)));
  });
}

// Wraps untrusted text in a block whose ID is a keyed hash of the record's number. The same
// record gives the same ID on every build. Text written before the block cannot work the ID out,
// because the key never reaches a model or a tool.
export function renderBlock(blockKey: string, seq: number, text: string): string {
  const id = createHmac('sha256', blockKey).update(`block:${seq}`).digest('hex').slice(0, 24);

  return `<block id="${id}">\n${text}\n</block id="${id}">`;
}
