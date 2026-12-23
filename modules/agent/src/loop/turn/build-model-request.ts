import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { AnswerMessage, ModelMessage, ModelRequest } from '../../types.ts';
import { FORGOTTEN_RESULT_TEXT } from '../constants.ts';
import { frameSystemMessage } from '../render/frame-system-message.ts';
import type { InputFrame } from '../render/render-input.ts';
import { renderInput } from '../render/render-input.ts';
import { renderNews } from '../render/render-news.ts';
import { renderRenewal } from '../render/render-renewal.ts';
import { toBlockID } from '../render/to-block-id.ts';
import type { LoopRecord } from '../state/types.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import type { LoopSettings } from '../types.ts';
import { collectOpenTurnStart } from './collect-open-turn-start.ts';
import { collectSentOrder } from './collect-sent-order.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import { findOpened } from './find-opened.ts';
import { isKeptInCompaction } from './is-kept-in-compaction.ts';
import { pickCacheKey } from './pick-cache-key.ts';
import { pickNewsItems } from './pick-news-items.ts';
import { isJsonObject } from './to-json-object.ts';
import type { Definitions, Opened, OpenedPayloads } from './types.ts';

// What a request takes beside its records and its prompt.
export interface RequestLayout extends InputFrame {
  readonly threadID: string;
  readonly settings: Pick<LoopSettings, 'recentTokens'>;
}

export type RequestPlan = RequestLayout & Definitions;

// The status lines lead every transcript, with the blocks that open it. After a compaction the summary
// follows, then the recent exchanges before it, then the turn that compacted and what came after. A
// forgotten answer takes its tool uses' results with it.
export function buildModelRequest(
  allRecords: readonly LoopRecord[],
  payloads: OpenedPayloads,
  plan: RequestPlan,
): ModelRequest {
  const records = dropOmittedTurns(allRecords);
  const findInput = makeToolUseInputFinder(records, payloads);
  const cacheKey = pickCacheKey(records, plan.threadID);

  const openingIndex = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[openingIndex];

  if (opening?.kind === 'renewed') {
    return {
      cacheKey,
      system: plan.system,
      tools: plan.tools,
      messages: buildRenewedMessages(records, payloads, openingIndex, plan),
    };
  }

  const compactedIndex = openingIndex;
  const compacted = records[compactedIndex];

  if (compacted === undefined || compacted.kind !== 'compacted') {
    return {
      cacheKey,
      system: plan.system,
      tools: plan.tools,
      messages: [
        ...buildLead(records, records, payloads, plan),
        ...collectMessages(records, payloads, findInput, plan),
      ],
    };
  }

  const summary = renderSummary(compacted, payloads.get(compacted.eventID), plan.timeZone);
  const before = records.slice(0, compactedIndex);
  const turnID = compacted.turnID;

  const current = before.filter(
    (record) => turnID !== null && pickTurnID(record) === turnID && isKeptInCompaction(record),
  );

  const sent = [...current, ...records.slice(compactedIndex + 1)];

  const messages: ModelMessage[] = [
    ...buildLead(records, sent, payloads, plan),
    ...(summary === null ? [] : [{ role: 'user' as const, text: summary }]),
    ...collectRecent(
      before.filter((record) => turnID === null || pickTurnID(record) !== turnID),
      payloads,
      plan,
    ).messages,
    ...collectMessages(sent, payloads, findInput, plan),
  ];

  return { cacheKey, system: plan.system, tools: plan.tools, messages };
}

// Finds the input of an answer's tool use, by the answer's event and the tool use's ID.
type FindToolUseInput = (answerID: string, toolUseID: string) => JsonObject;

// Each tool use's input from its input record, which the loop writes right after the answer. A
// provider may number its tool uses afresh in each answer, so an ID alone names no tool use. An
// input that would not open, or that the log doesn't hold, reads as an empty one.
function makeToolUseInputFinder(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
): FindToolUseInput {
  const own = new Map<string, JsonObject>();
  const newest = new Map<string, JsonObject>();

  let answerID = '';

  for (const record of records) {
    if (record.kind === 'message') {
      answerID = record.eventID;
    }

    if (record.kind !== 'tool-use-input') {
      continue;
    }

    const opened = payloads.get(record.eventID);
    const input = opened?.kind === 'present' ? opened.payload['input'] : undefined;
    const readable = isJsonObject(input) ? input : {};

    own.set(`${answerID}/${record.toolUseID}`, readable);
    newest.set(record.toolUseID, readable);
  }

  return (answer, toolUseID) => own.get(`${answer}/${toolUseID}`) ?? newest.get(toolUseID) ?? {};
}

// A renewal opens with the newest summary, which a forget never erases, then the thread's recent
// messages, then everything after the renewal.
function buildRenewedMessages(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
  openingIndex: number,
  plan: RequestPlan,
): ModelMessage[] {
  const findInput = makeToolUseInputFinder(records, payloads);
  const opening = records[openingIndex];

  const compacted = records
    .slice(0, openingIndex)
    .findLast((record) => record.kind === 'compacted');

  const summary =
    compacted === undefined
      ? null
      : renderSummary(compacted, payloads.get(compacted.eventID), plan.timeZone);

  const renewal = opening === undefined ? null : renderRenewalMessage(opening, payloads, plan);
  const replayed = opening === undefined ? null : renderReplayedNews(opening, payloads, plan);

  const sent = [
    ...collectOpenTurnStart(records.slice(0, openingIndex)),
    ...records.slice(openingIndex + 1),
  ];

  return [
    ...buildLead(records, sent, payloads, plan),
    ...(summary === null ? [] : [{ role: 'user' as const, text: summary }]),
    ...(renewal === null ? [] : [{ role: 'user' as const, text: renewal }]),
    ...(replayed === null ? [] : [{ role: 'user' as const, text: replayed }]),
    ...collectMessages(sent, payloads, findInput, plan),
  ];
}

const SUMMARY_LEAD = 'The transcript was shortened. This is the summary you wrote of it:';

function renderSummary(
  record: LoopRecord,
  opened: Opened | undefined,
  timeZone: string,
): string | null {
  const summary = pickText(opened, 'summary');

  return summary === null
    ? null
    : frameRecord(record, 'summary', `${SUMMARY_LEAD}\n\n${summary}`, timeZone);
}

function pickText(opened: Opened | undefined, key: string): string | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  const value = opened.payload[key];

  return typeof value === 'string' ? value : null;
}

// A record's own text in v1's system element, stamped with when the record was written.
function frameRecord(record: LoopRecord, type: string, body: string, timeZone: string): string {
  return frameSystemMessage({
    type,
    blockID: toBlockID(record.eventID),
    at: formatMessageTime(record.atMs, timeZone, record.atMs),
    body,
  });
}

function renderRenewalMessage(
  opening: LoopRecord,
  payloads: OpenedPayloads,
  plan: RequestPlan,
): string | null {
  const body = renderRenewal(opening, payloads.get(opening.eventID), plan);

  return body === null ? null : frameRecord(opening, 'recent-turns', body, plan.timeZone);
}

// The news of the turns whose messages the renewal carries, told again.
function renderReplayedNews(
  opening: LoopRecord,
  payloads: OpenedPayloads,
  plan: RequestPlan,
): string | null {
  const items = pickNewsItems(payloads.get(opening.eventID), 'news');
  const body = renderNews(items, 'replay', plan.timeZone);

  return body === null ? null : frameRecord(opening, 'events', body, plan.timeZone);
}

// What the transcript opened with, in one message as v1 sent it: the status lines, then each block that
// opens it, from the context that the request sends.
function buildLead(
  records: readonly LoopRecord[],
  sent: readonly LoopRecord[],
  payloads: OpenedPayloads,
  plan: RequestPlan,
): ModelMessage[] {
  const status = renderStatus(findOpened(records), payloads, plan.timeZone);

  const blocks = sent
    .filter((record) => record.kind === 'context')
    .flatMap((record) =>
      collectBlocks(payloads.get(record.eventID)).flatMap((block) =>
        block.opensAs === null
          ? []
          : [frameRecord(record, block.opensAs, block.text, plan.timeZone)],
      ),
    );

  const parts = [...(status === null ? [] : [status]), ...blocks];

  return parts.length === 0 ? [] : [{ role: 'user', text: parts.join('\n\n') }];
}

// The lines the transcript opened with, or null when it has none.
function renderStatus(
  opened: LoopRecord | undefined,
  payloads: OpenedPayloads,
  timeZone: string,
): string | null {
  const payload = opened === undefined ? undefined : payloads.get(opened.eventID);
  const status = payload?.kind === 'present' ? payload.payload['status'] : undefined;

  if (opened === undefined || !Array.isArray(status) || status.length === 0) {
    return null;
  }

  const lines = status.map((line) => `- ${String(line)}`);

  return frameRecord(opened, 'status', lines.join('\n'), timeZone);
}

interface KeptBlock {
  readonly title: string;
  readonly text: string;

  // The system-message type of a block that leads the transcript, or null for any other.
  readonly opensAs: string | null;
}

function collectBlocks(opened: Opened | undefined): readonly KeptBlock[] {
  const blocks = opened?.kind === 'present' ? opened.payload['blocks'] : undefined;

  return Array.isArray(blocks)
    ? blocks.flatMap((block: unknown) =>
        isRecord(block) && typeof block['title'] === 'string' && typeof block['text'] === 'string'
          ? [
              {
                title: block['title'],
                text: block['text'],
                opensAs: typeof block['opensAs'] === 'string' ? block['opensAs'] : null,
              },
            ]
          : [],
      )
    : [];
}

function collectMessages(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
  findInput: FindToolUseInput,
  plan: RequestPlan,
): ModelMessage[] {
  const messages: ModelMessage[] = [];

  const toolUseNames = new Map<string, string>();

  for (const record of collectSentOrder(records)) {
    const opened = payloads.get(record.eventID);

    if (record.kind === 'input') {
      messages.push({ role: 'user', text: renderInput(record, opened, plan) });
    }

    if (record.kind === 'news') {
      const text = renderNews(pickNewsItems(opened, 'items'), 'live', plan.timeZone);

      if (text !== null) {
        messages.push({ role: 'user', text: frameRecord(record, 'events', text, plan.timeZone) });
      }
    }

    if (record.kind === 'task-state') {
      const text = pickText(opened, 'text');

      if (text !== null) {
        messages.push({
          role: 'user',
          text: frameRecord(record, 'task-state', text, plan.timeZone),
        });
      }
    }

    if (record.kind === 'heads-up') {
      const text = pickText(opened, 'text');

      if (text !== null) {
        messages.push({
          role: 'user',
          text: frameRecord(record, 'compaction', text, plan.timeZone),
        });
      }
    }

    if (record.kind === 'context') {
      const text = renderContext(opened);

      if (text !== null) {
        messages.push({ role: 'user', text: frameRecord(record, 'context', text, plan.timeZone) });
      }
    }

    if (record.kind === 'message') {
      const message = pickAnswer(opened);

      if (message === null) {
        messages.push(buildTextAnswer('(You no longer have this answer: it was forgotten.)'));
        continue;
      }

      for (const ref of record.toolUses) {
        toolUseNames.set(ref.id, ref.name);
      }

      messages.push(
        restoreToolUseInputs(message, (toolUseID) => findInput(record.eventID, toolUseID)),
      );
    }

    if (record.kind === 'tool-use-ended' && record.outcome !== 'stopped') {
      const name = toolUseNames.get(record.toolUseID);

      if (name !== undefined) {
        messages.push(buildResult(record.toolUseID, name, opened));
      }
    }
  }

  return messages;
}

// The blocks of a context record beside those that lead the transcript, or null when it has none.
function renderContext(opened: Opened | undefined): string | null {
  const blocks = collectBlocks(opened).filter((block) => block.opensAs === null);

  return blocks.length === 0
    ? null
    : blocks.map((block) => `## ${block.title}\n\n${block.text}`).join('\n\n');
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

function restoreToolUseInputs(
  message: AnswerMessage,
  findInput: (toolUseID: string) => JsonObject,
): AnswerMessage {
  return {
    ...message,
    content: message.content.map((block) =>
      block.type === 'tool-use' ? { ...block, input: findInput(block.id) } : block,
    ),
  };
}

function buildResult(toolUseID: string, name: string, opened: Opened | undefined): ModelMessage {
  if (opened?.kind !== 'present') {
    return { role: 'result', toolUseID, name, isError: false, text: FORGOTTEN_RESULT_TEXT };
  }

  const text = opened.payload['text'];
  const isError = opened.payload['isError'];

  return {
    role: 'result',
    toolUseID,
    name,
    isError: isError === true,
    text: typeof text === 'string' ? text : '(This result could not be opened.)',
  };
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
  plan: RequestLayout,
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
  frame: InputFrame,
): ModelMessage | null {
  if (record.kind === 'input' && opened?.kind === 'present') {
    return { role: 'user', text: renderInput(record, opened, frame) };
  }

  if (record.kind === 'message' && record.stop !== 'tool_uses') {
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
