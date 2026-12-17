import type { JsonObject } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { LoopRecord } from '../state/types.ts';
import type {
  AnswerMessage,
  LoopSettings,
  ModelMessage,
  ModelRequest,
  ToolDeclaration,
} from '../types.ts';
import { collectOpenTurnStart } from './collect-open-turn-start.ts';
import { renderRenewal } from './render-renewal.ts';
import { isJsonObject } from './to-json-object.ts';
import type { Opened, OpenedPayloads } from './types.ts';

export interface RequestPlan {
  readonly threadID: string;
  readonly system: string;
  readonly tools: readonly ToolDeclaration[];
  readonly settings: Pick<LoopSettings, 'recentTokens'>;
}

// After a compaction the transcript opens with the summary, then the recent exchanges before it,
// then the turn that compacted and everything after. A forgotten answer takes its calls' results
// with it, since a result needs the call it answers.
export function buildModelRequest(
  allRecords: readonly LoopRecord[],
  payloads: OpenedPayloads,
  plan: RequestPlan,
): ModelRequest {
  const records = dropOmittedTurns(allRecords);
  const inputs = collectCallInputs(records, payloads);

  const openingIndex = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[openingIndex];

  if (opening?.kind === 'renewed') {
    return {
      cacheKey: opening.eventID,
      system: plan.system,
      tools: plan.tools,
      messages: buildRenewedMessages(records, payloads, inputs, openingIndex),
    };
  }

  const compactedIndex = openingIndex;
  const compacted = records[compactedIndex];
  const messages: ModelMessage[] = [];

  if (compacted === undefined || compacted.kind !== 'compacted') {
    messages.push(...collectMessages(records, payloads, inputs));

    return { cacheKey: plan.threadID, system: plan.system, tools: plan.tools, messages };
  }

  const summary = pickText(payloads.get(compacted.eventID), 'summary');
  const before = records.slice(0, compactedIndex);
  const turnID = compacted.turnID;

  // The compacting turn's own messages and context stay word for word; its answers and results
  // are in the summary.
  const current = before.filter(
    (record) =>
      turnID !== null &&
      pickTurnID(record) === turnID &&
      (record.kind === 'input' || record.kind === 'context' || record.kind === 'settled'),
  );

  if (summary !== null) {
    messages.push({ role: 'user', text: renderSummary(summary) });
  }

  messages.push(
    ...collectRecent(
      before.filter((record) => turnID === null || pickTurnID(record) !== turnID),
      payloads,
      plan.settings.recentTokens,
    ),
    ...collectMessages([...current, ...records.slice(compactedIndex + 1)], payloads, inputs),
  );

  return { cacheKey: compacted.eventID, system: plan.system, tools: plan.tools, messages };
}

// A quiet wake's turn keeps its records, and the model never sees them again. A summary made in
// that turn stays, since it covers the conversation before the wake.
function dropOmittedTurns(records: readonly LoopRecord[]): readonly LoopRecord[] {
  const omitted = new Set(
    records.flatMap((record) =>
      record.kind === 'turn-ended' && record.omitted ? [record.turnID] : [],
    ),
  );

  return omitted.size === 0
    ? records
    : records.filter(
        (record) =>
          record.kind === 'compacted' ||
          !('turnID' in record && record.turnID !== null && omitted.has(record.turnID)),
      );
}

// Each call's input from its newest input record. A forgotten input reads as an empty one.
function collectCallInputs(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
): ReadonlyMap<string, JsonObject> {
  const inputs = new Map<string, JsonObject>();

  for (const record of records) {
    if (record.kind !== 'call-input') {
      continue;
    }

    const opened = payloads.get(record.eventID);
    const input = opened?.kind === 'present' ? opened.payload['input'] : undefined;
    const readable = isJsonObject(input) ? input : {};

    inputs.set(record.callID, readable);
  }

  return inputs;
}

// A renewal opens with the newest summary that is still readable, then the thread's recent
// messages, then everything after the renewal.
function buildRenewedMessages(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
  inputs: ReadonlyMap<string, JsonObject>,
  openingIndex: number,
): ModelMessage[] {
  const opening = records[openingIndex];

  const compacted = records
    .slice(0, openingIndex)
    .findLast((record) => record.kind === 'compacted' && !record.erased);

  const summary =
    compacted === undefined ? null : pickText(payloads.get(compacted.eventID), 'summary');

  const renewal =
    opening === undefined ? null : renderRenewal(opening, payloads.get(opening.eventID));

  return [
    ...(summary === null ? [] : [{ role: 'user' as const, text: renderSummary(summary) }]),
    ...(renewal === null ? [] : [{ role: 'user' as const, text: renewal }]),
    ...collectMessages(
      [...collectOpenTurnStart(records.slice(0, openingIndex)), ...records.slice(openingIndex + 1)],
      payloads,
      inputs,
    ),
  ];
}

function pickText(opened: Opened | undefined, key: string): string | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  const value = opened.payload[key];

  return typeof value === 'string' ? value : null;
}

// The words a summary message opens with, so a compaction can tell it from the messages after it.
export const SUMMARY_LEAD = 'The transcript was shortened. This is the summary you wrote of it:';

function renderSummary(summary: string): string {
  return `${SUMMARY_LEAD}\n\n${summary}`;
}

function collectMessages(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
  inputs: ReadonlyMap<string, JsonObject>,
): ModelMessage[] {
  const messages: ModelMessage[] = [];

  const callNames = new Map<string, string>();

  for (const record of records) {
    const opened = payloads.get(record.eventID);

    if (record.kind === 'input') {
      messages.push({ role: 'user', text: renderInput(opened) });
    }

    if (record.kind === 'settled') {
      messages.push({ role: 'user', text: renderSettled(opened) });
    }

    if (record.kind === 'context') {
      const text = renderContext(opened);

      if (text !== null) {
        messages.push({ role: 'user', text });
      }
    }

    if (record.kind === 'message') {
      const message = pickAnswer(opened);

      if (message === null) {
        messages.push(buildTextAnswer('(You no longer have this answer: it was forgotten.)'));
        continue;
      }

      for (const call of record.calls) {
        callNames.set(call.id, call.name);
      }

      messages.push(restoreCallInputs(message, inputs));
    }

    if (record.kind === 'call-ended' && record.outcome !== 'stopped') {
      const name = callNames.get(record.callID);

      if (name !== undefined) {
        messages.push(buildResult(record.callID, name, opened));
      }
    }
  }

  return messages;
}

function renderInput(opened: Opened | undefined): string {
  if (opened?.kind !== 'present') {
    return opened?.kind === 'damaged'
      ? '(This message could not be opened.)'
      : '(This message was forgotten.)';
  }

  const text = opened.payload['text'];
  const sender = opened.payload['sender'];

  if (typeof text !== 'string') {
    return '(This message could not be opened.)';
  }

  return typeof sender === 'string' ? `[Delivered by ${sender}]\n${text}` : text;
}

function renderSettled(opened: Opened | undefined): string {
  return pickText(opened, 'text') ?? '(This notice of a held call could not be opened.)';
}

function renderContext(opened: Opened | undefined): string | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  const blocks = opened.payload['blocks'];

  if (!Array.isArray(blocks) || blocks.length === 0) {
    return null;
  }

  return blocks
    .flatMap((block: unknown) =>
      isRecord(block) && typeof block['title'] === 'string' && typeof block['text'] === 'string'
        ? [`## ${block['title']}\n\n${block['text']}`]
        : [],
    )
    .join('\n\n');
}

function pickAnswer(opened: Opened | undefined): AnswerMessage | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  const message = opened.payload['message'];

  return isAnswerMessage(message) ? message : null;
}

function isAnswerMessage(value: unknown): value is AnswerMessage {
  return (
    isRecord(value) &&
    value['role'] === 'assistant' &&
    Array.isArray(value['content']) &&
    isRecord(value['source'])
  );
}

function buildTextAnswer(text: string): AnswerMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    source: { provider: 'nixie', api: 'transcript', model: 'transcript' },
  };
}

function restoreCallInputs(
  message: AnswerMessage,
  inputs: ReadonlyMap<string, JsonObject>,
): AnswerMessage {
  return {
    ...message,
    content: message.content.map((block) =>
      block.type === 'call' ? { ...block, input: inputs.get(block.id) ?? {} } : block,
    ),
  };
}

function buildResult(callID: string, name: string, opened: Opened | undefined): ModelMessage {
  if (opened?.kind !== 'present') {
    return { role: 'result', callID, name, isError: false, text: '(This result was forgotten.)' };
  }

  const text = opened.payload['text'];
  const isError = opened.payload['isError'];

  return {
    role: 'result',
    callID,
    name,
    isError: isError === true,
    text: typeof text === 'string' ? text : '(This result could not be opened.)',
  };
}

function pickTurnID(record: LoopRecord): string | null {
  return 'turnID' in record ? record.turnID : null;
}

// Newest first, whole exchanges only, until the next one would pass the budget. A token is about 4
// characters of text.
function collectRecent(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
  budgetTokens: number,
): ModelMessage[] {
  const recent: ModelMessage[] = [];
  let usedTokens = 0;

  for (const record of records.toReversed()) {
    const message = buildRecentMessage(record, payloads.get(record.eventID));

    if (message === null) {
      continue;
    }

    const tokens = Math.ceil(pickMessageText(message).length / 4);

    if (usedTokens + tokens > budgetTokens) {
      break;
    }

    usedTokens += tokens;

    recent.unshift(message);
  }

  return recent;
}

function buildRecentMessage(record: LoopRecord, opened: Opened | undefined): ModelMessage | null {
  if (record.kind === 'input' && opened?.kind === 'present') {
    return { role: 'user', text: renderInput(opened) };
  }

  if (record.kind === 'settled' && opened?.kind === 'present') {
    return { role: 'user', text: renderSettled(opened) };
  }

  if (record.kind === 'message' && record.stop !== 'calls') {
    const answer = pickAnswer(opened);
    const text = answer === null ? '' : collectAnswerText(answer);

    return text === '' ? null : buildTextAnswer(text);
  }

  return null;
}

function pickMessageText(message: ModelMessage): string {
  if (message.role === 'assistant') {
    return collectAnswerText(message);
  }

  return message.text;
}

export function collectAnswerText(message: AnswerMessage): string {
  return message.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')
    .trim();
}
