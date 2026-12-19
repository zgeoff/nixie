import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { renderPicturesLeftOut } from '../../pictures/render-pictures-left-out.ts';
import type { AnswerMessage, ModelMessage, ModelRequest, ToolSpec } from '../../types.ts';
import { addPictures } from '../pictures/add-pictures.ts';
import type { RequestPictures } from '../pictures/add-pictures.ts';
import { collectPictures } from '../pictures/collect-pictures.ts';
import { frameSystemMessage } from '../render/frame-system-message.ts';
import type { InputFrame } from '../render/render-input.ts';
import { renderInput } from '../render/render-input.ts';
import { renderRenewal } from '../render/render-renewal.ts';
import { toBlockID } from '../render/to-block-id.ts';
import type { LoopRecord } from '../state/types.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import type { LoopSettings } from '../types.ts';
import { collectOpenTurnStart } from './collect-open-turn-start.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import { isJsonObject } from './to-json-object.ts';
import type { Opened, OpenedPayloads } from './types.ts';

export interface RequestPlan extends InputFrame {
  readonly threadID: string;
  readonly system: string;
  readonly tools: readonly ToolSpec[];
  readonly settings: Pick<LoopSettings, 'recentTokens'>;
  readonly pictures: RequestPictures;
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
      messages: buildRenewedMessages(records, payloads, openingIndex, plan),
    };
  }

  const compactedIndex = openingIndex;
  const compacted = records[compactedIndex];
  const messages: ModelMessage[] = [];

  if (compacted === undefined || compacted.kind !== 'compacted') {
    messages.push(...collectMessages(records, payloads, inputs, plan));

    return {
      cacheKey: pickCacheKey(records, plan),
      system: plan.system,
      tools: plan.tools,
      messages,
    };
  }

  const summary = renderSummary(compacted, payloads.get(compacted.eventID), plan.zone);
  const before = records.slice(0, compactedIndex);
  const turnID = compacted.turnID;

  // The compacting turn's own messages and context stay word for word; its answers and results
  // are in the summary.
  const current = before.filter(
    (record) =>
      turnID !== null &&
      pickTurnID(record) === turnID &&
      (record.kind === 'input' || record.kind === 'context' || record.kind === 'heads-up'),
  );

  if (summary !== null) {
    messages.push({ role: 'user', text: summary });
  }

  messages.push(
    ...collectRecent(
      before.filter((record) => turnID === null || pickTurnID(record) !== turnID),
      payloads,
      plan,
    ).messages,
    ...collectMessages([...current, ...records.slice(compactedIndex + 1)], payloads, inputs, plan),
  );

  return { cacheKey: compacted.eventID, system: plan.system, tools: plan.tools, messages };
}

// Each call's input from its input record. An input that would not open reads as an empty one.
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

// A renewal opens with the newest summary, which a forget never erases, then the thread's recent
// messages, then everything after the renewal.
function buildRenewedMessages(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
  openingIndex: number,
  plan: RequestPlan,
): ModelMessage[] {
  const inputs = collectCallInputs(records, payloads);
  const opening = records[openingIndex];

  const compacted = records
    .slice(0, openingIndex)
    .findLast((record) => record.kind === 'compacted');

  const summary =
    compacted === undefined
      ? null
      : renderSummary(compacted, payloads.get(compacted.eventID), plan.zone);

  const renewal = opening === undefined ? null : renderRenewalMessage(opening, payloads, plan);

  return [
    ...(summary === null ? [] : [{ role: 'user' as const, text: summary }]),
    ...(renewal === null ? [] : [{ role: 'user' as const, text: renewal }]),
    ...collectMessages(
      [...collectOpenTurnStart(records.slice(0, openingIndex)), ...records.slice(openingIndex + 1)],
      payloads,
      inputs,
      plan,
    ),
  ];
}

const SUMMARY_LEAD = 'The transcript was shortened. This is the summary you wrote of it:';

function renderSummary(
  record: LoopRecord,
  opened: Opened | undefined,
  zone: string,
): string | null {
  const summary = pickText(opened, 'summary');

  return summary === null
    ? null
    : frameRecord(record, 'summary', `${SUMMARY_LEAD}\n\n${summary}`, zone);
}

function pickText(opened: Opened | undefined, key: string): string | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  const value = opened.payload[key];

  return typeof value === 'string' ? value : null;
}

// A record's own text in v1's system element, stamped with when the record was written.
function frameRecord(record: LoopRecord, type: string, body: string, zone: string): string {
  return frameSystemMessage({
    type,
    blockID: toBlockID(record.eventID),
    at: formatMessageTime(record.atMs, zone, record.atMs),
    body,
  });
}

function renderRenewalMessage(
  opening: LoopRecord,
  payloads: OpenedPayloads,
  plan: RequestPlan,
): string | null {
  const body = renderRenewal(opening, payloads.get(opening.eventID), plan);

  return body === null ? null : frameRecord(opening, 'recent-turns', body, plan.zone);
}

function collectMessages(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
  inputs: ReadonlyMap<string, JsonObject>,
  plan: RequestPlan,
): ModelMessage[] {
  const messages: ModelMessage[] = [];

  const callNames = new Map<string, string>();

  for (const record of records) {
    const opened = payloads.get(record.eventID);

    if (record.kind === 'input') {
      messages.push(buildInput(record, opened, plan));
    }

    if (record.kind === 'heads-up') {
      const text = pickText(opened, 'text');

      if (text !== null) {
        messages.push({
          role: 'user',
          text: frameRecord(record, 'compaction', text, plan.zone),
        });
      }
    }

    if (record.kind === 'context') {
      const text = renderContext(opened);

      if (text !== null) {
        messages.push({ role: 'user', text: frameRecord(record, 'context', text, plan.zone) });
      }
    }

    if (record.kind === 'message') {
      const message = pickAnswer(opened);

      if (message === null) {
        messages.push(buildTextAnswer('(You no longer have this answer: it was forgotten.)'));
      } else {
        for (const call of record.calls) {
          callNames.set(call.id, call.name);
        }

        messages.push(restoreCallInputs(message, inputs));
      }
    }

    if (record.kind === 'call-ended' && record.outcome !== 'stopped') {
      const name = callNames.get(record.callID);

      if (name !== undefined) {
        const result = buildResult(record.callID, name, opened);
        const pictures = collectPictures(record, opened);

        messages.push(addPictures(result, record.eventID, pictures, plan.pictures));
      }
    }

    const notice = plan.pictures.notices.get(record.eventID);

    if (notice !== undefined) {
      messages.push({ role: 'user', text: frameRecord(record, 'images', notice, plan.zone) });
    }
  }

  return messages;
}

type UserMessage = Extract<ModelMessage, { role: 'user' }>;

// A message whose own pictures are more than a request carries says so, beside their markers.
function buildInput(
  record: Extract<LoopRecord, { kind: 'input' }>,
  opened: Opened | undefined,
  plan: RequestPlan,
): UserMessage {
  const pictures = collectPictures(record, opened);

  const message = addPictures<UserMessage>(
    { role: 'user', text: renderInput(record, opened, plan) },
    record.eventID,
    pictures,
    plan.pictures,
  );

  if (!plan.pictures.oversized.has(record.eventID)) {
    return message;
  }

  const notice = renderPicturesLeftOut(pictures.length);

  return {
    ...message,
    text: `${message.text}\n${frameRecord(record, 'images', notice, plan.zone)}`,
  };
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

function buildResult(
  callID: string,
  name: string,
  opened: Opened | undefined,
): Extract<ModelMessage, { role: 'result' }> {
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

// The thread's own key, or a fresh start's, so two transcripts of one thread never share a cache.
function pickCacheKey(records: readonly LoopRecord[], plan: RequestPlan): string {
  const [first] = records;

  return first?.kind === 'cleared' && first.reason === 'fresh' ? first.eventID : plan.threadID;
}

function pickTurnID(record: LoopRecord): string | null {
  return 'turnID' in record ? record.turnID : null;
}

interface RecentExchanges {
  readonly messages: readonly ModelMessage[];

  // Whether a message would have passed the budget, so no older record can show.
  readonly isCut: boolean;
}

// Newest first, whole exchanges only, until the next one would pass the budget. A token is about 4
// characters of text.
export function collectRecent(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
  plan: RequestPlan,
): RecentExchanges {
  const recent: ModelMessage[] = [];
  const budgetTokens = plan.settings.recentTokens;
  let usedTokens = 0;

  for (const record of records.toReversed()) {
    const message = buildRecentMessage(record, payloads.get(record.eventID), plan);

    if (message === null) {
      continue;
    }

    const tokens = Math.ceil(pickMessageText(message).length / 4);

    if (usedTokens + tokens > budgetTokens) {
      return { messages: recent, isCut: true };
    }

    usedTokens += tokens;

    recent.unshift(message);
  }

  return { messages: recent, isCut: false };
}

function buildRecentMessage(
  record: LoopRecord,
  opened: Opened | undefined,
  plan: RequestPlan,
): ModelMessage | null {
  if (record.kind === 'input' && opened?.kind === 'present') {
    return buildInput(record, opened, plan);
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
