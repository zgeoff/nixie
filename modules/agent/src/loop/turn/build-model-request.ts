import type { JsonObject } from '@heynixie/kernel';
import type { AnswerMessage, ModelMessage, ModelRequest, ToolSpec } from '../../types.ts';
import { FORGOTTEN_RESULT_TEXT, LOOP_KINDS } from '../constants.ts';
import { collectFileMarkers } from '../render/collect-file-markers.ts';
import { collectShownPictures } from '../render/collect-shown-pictures.ts';
import { frameSystemMessage } from '../render/frame-system-message.ts';
import type { InputFrame } from '../render/render-input.ts';
import { collectInputPictures, renderInput } from '../render/render-input.ts';
import { renderNews } from '../render/render-news.ts';
import { renderPictureNotice } from '../render/render-picture-notice.ts';
import { renderRenewal } from '../render/render-renewal.ts';
import { renderToolGroups } from '../render/render-tool-groups.ts';
import { toBlockID } from '../render/to-block-id.ts';
import type { LoopRecord, ZonedRecord } from '../state/types.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import type { LoopSettings } from '../types.ts';
import { buildTextAnswer } from './build-text-answer.ts';
import { collectAnswerText } from './collect-answer-text.ts';
import { collectBeforeSummary } from './collect-before-summary.ts';
import { collectSentOrder } from './collect-sent-order.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import { findOpened } from './find-opened.ts';
import { joinAnswers } from './join-answers.ts';
import { parseOpened } from './parse-opened.ts';
import { pickCacheKey } from './pick-cache-key.ts';
import { pickNewLoads } from './pick-new-loads.ts';
import type { PictureNotice, PicturePlan } from './pick-picture-plan.ts';
import { pickSentRecords } from './pick-sent-records.ts';
import { pickWords } from './pick-words.ts';
import type { Opened, OpenedPayloads, SentDefinitions } from './types.ts';

// What a request takes beside its records and its prompt.
export interface RequestLayout extends InputFrame {
  readonly threadID: string;
  readonly settings: Pick<LoopSettings, 'recentTokens'>;
}

export interface RequestPlan extends RequestLayout, SentDefinitions {
  readonly compaction?: { readonly turnID: string; readonly instruction: string };

  // The zone the transcript opened in, for a summary that keeps none of its own.
  readonly zone: string;

  // Left out for a transcript that names no file.
  readonly notices?: PicturePlan['notices'];
}

// The status lines lead every transcript, with the blocks that open it. After a compaction the summary
// follows, then the recent exchanges before it, then the turn that compacted and what came after.
// Omit tool results from the request when their answer is unavailable and can't name the calls.
export function buildModelRequest(
  allRecords: readonly LoopRecord[],
  payloads: OpenedPayloads,
  plan: RequestPlan,
): ModelRequest {
  const records = dropOmittedTurns(allRecords);
  const system = plan.system;
  const findInput = makeToolUseInputFinder(records, payloads);
  const cacheKey = pickCacheKey(records, plan.threadID);

  const openingIndex = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[openingIndex];

  if (opening?.kind === 'renewed') {
    return {
      cacheKey,
      system,
      tools: plan.tools,
      messages: buildRenewedMessages(records, payloads, openingIndex, plan),
    };
  }

  const compactedIndex = openingIndex;
  const compacted = records[compactedIndex];

  if (compacted === undefined || compacted.kind !== 'compacted') {
    return {
      cacheKey,
      system,
      tools: plan.tools,
      messages: [
        ...buildLead(records, records, payloads),
        ...collectMessages(records, payloads, findInput, plan),
      ],
    };
  }

  const summary = renderSummary(compacted, payloads.get(compacted.eventID), plan.zone);
  const before = collectBeforeSummary(records.slice(0, compactedIndex), compacted.turnID);
  const sent = pickSentRecords(records);

  const messages: ModelMessage[] = [
    ...buildLead(records, sent, payloads),
    ...(summary === null ? [] : [{ role: 'user' as const, text: summary }]),
    ...joinAnswers(collectRecent(before, payloads, plan).messages),
    ...collectMessages(sent, payloads, findInput, plan),
  ];

  return { cacheKey, system, tools: plan.tools, messages };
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

    const readable = pickWords(LOOP_KINDS.toolUseInput, payloads.get(record.eventID))?.input ?? {};

    own.set(`${answerID}/${record.toolUseID}`, readable);
    newest.set(record.toolUseID, readable);
  }

  return (answer, toolUseID) => own.get(`${answer}/${toolUseID}`) ?? newest.get(toolUseID) ?? {};
}

// A renewal opens with the latest summary, recent messages and records since renewal.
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
      : renderSummary(compacted, payloads.get(compacted.eventID), plan.zone);

  const renewal =
    opening?.kind === 'renewed' ? renderRenewalMessage(opening, payloads, plan) : null;

  const replayed = opening?.kind === 'renewed' ? renderReplayedNews(opening, payloads) : null;
  const sent = pickSentRecords(records);

  return [
    ...buildLead(records, sent, payloads),
    ...(summary === null ? [] : [{ role: 'user' as const, text: summary }]),
    ...(renewal === null ? [] : [{ role: 'user' as const, text: renewal }]),
    ...(replayed === null ? [] : [{ role: 'user' as const, text: replayed }]),
    ...collectMessages(sent, payloads, findInput, plan),
  ];
}

const SUMMARY_LEAD = 'The transcript was shortened. This is the summary you wrote of it:';

const SUMMARY_CARE =
  'You wrote this summary from recollection. Before you rely on a decision in it, check its note or message ID.';

function renderSummary(
  record: Extract<LoopRecord, { kind: 'compacted' }>,
  opened: Opened | undefined,
  openedZone: string,
): string | null {
  const zone = record.zone ?? openedZone;
  const summary = pickWords(LOOP_KINDS.compacted, opened)?.summary ?? null;

  return summary === null
    ? null
    : frameRecord(
        { ...record, zone },
        'summary',
        `${SUMMARY_LEAD}\n\n${summary}\n\n${SUMMARY_CARE}`,
      );
}

// A record's own text in a system element, stamped with when the record was written.
function frameRecord(
  record: Pick<ZonedRecord, 'eventID' | 'atMs' | 'zone'>,
  type: string,
  body: string,
): string {
  return frameSystemMessage({
    type,
    blockID: toBlockID(record.eventID),
    at: formatMessageTime(record.atMs, record.zone, record.atMs),
    body,
  });
}

type RenewedRecord = Extract<LoopRecord, { kind: 'renewed' }>;

function renderRenewalMessage(
  opening: RenewedRecord,
  payloads: OpenedPayloads,
  plan: RequestPlan,
): string | null {
  const body = renderRenewal(opening, payloads.get(opening.eventID), plan);

  return body === null ? null : frameRecord(opening, 'recent-turns', body);
}

// The news of the turns whose messages the renewal carries, told again.
function renderReplayedNews(opening: RenewedRecord, payloads: OpenedPayloads): string | null {
  const items = pickWords(LOOP_KINDS.renewed, payloads.get(opening.eventID))?.news ?? [];
  const body = renderNews(items, 'replay', opening.zone);

  return body === null ? null : frameRecord(opening, 'events', body);
}

// What the transcript opened with, in one message: the status lines, the groups of tools, then each block
// that opens it, from the context that the request sends.
function buildLead(
  records: readonly LoopRecord[],
  sent: readonly LoopRecord[],
  payloads: OpenedPayloads,
): ModelMessage[] {
  const opened = findOpened(records);
  const status = renderStatus(opened, payloads);
  const tools = renderGroups(opened, payloads);

  const blocks = sent
    .filter((record) => record.kind === 'context')
    .flatMap((record) =>
      collectBlocks(payloads.get(record.eventID)).flatMap((block) =>
        block.opensAs === undefined || block.text === ''
          ? []
          : [frameRecord(record, block.opensAs, block.text)],
      ),
    );

  const parts = [
    ...(status === null ? [] : [status]),
    ...(tools === null ? [] : [tools]),
    ...blocks,
  ];

  return parts.length === 0 ? [] : [{ role: 'user', text: parts.join('\n\n') }];
}

// The lines the transcript opened with, or null when it has none.
function renderStatus(opened: ZonedRecord | undefined, payloads: OpenedPayloads): string | null {
  if (opened === undefined) {
    return null;
  }

  const status = pickWords(LOOP_KINDS.opened, payloads.get(opened.eventID))?.status ?? [];

  if (status.length === 0) {
    return null;
  }

  const lines = status.map((line) => `- ${line}`);

  return frameRecord(opened, 'status', lines.join('\n'));
}

// The groups of tools as the transcript opened, or null when it had none.
function renderGroups(opened: ZonedRecord | undefined, payloads: OpenedPayloads): string | null {
  if (opened === undefined) {
    return null;
  }

  const groups = pickWords(LOOP_KINDS.opened, payloads.get(opened.eventID))?.groups ?? [];
  const text = renderToolGroups(groups);

  return text === null ? null : frameRecord(opened, 'tools', text);
}

function collectBlocks(opened: Opened | undefined) {
  return pickWords(LOOP_KINDS.context, opened)?.blocks ?? [];
}

function collectMessages(
  records: readonly LoopRecord[],
  payloads: OpenedPayloads,
  findInput: FindToolUseInput,
  plan: RequestPlan,
): ModelMessage[] {
  const messages: ModelMessage[] = [];

  // An answer from before the transcript opened came from the model that the turn moved from.
  const openedSeq = findOpened(records)?.seq ?? 0;

  const toolUseNames = new Map<string, string>();
  const sentTools = new Set(plan.tools.map((tool) => tool.name));

  let compaction = plan.compaction;

  for (const record of collectSentOrder(records)) {
    const opened = payloads.get(record.eventID);

    if (record.kind === 'input') {
      const pictures = opened?.kind === 'present' ? collectInputPictures(record, plan) : [];

      messages.push({
        role: 'user',
        text: renderInput(record, opened, plan),
        ...(pictures.length === 0 ? {} : { pictures }),
      });
    }

    if (record.kind === 'request-started') {
      messages.push(...buildNotice(plan.notices?.get(record.requestID), plan.zone));

      if (compaction?.turnID === record.turnID && record.purpose === 'compaction') {
        messages.push({ role: 'user', text: compaction.instruction });

        compaction = undefined;
      }
    }

    if (record.kind === 'news') {
      const text = renderNews(pickWords(LOOP_KINDS.news, opened)?.items ?? [], 'live', record.zone);

      if (text !== null) {
        messages.push({ role: 'user', text: frameRecord(record, 'events', text) });
      }
    }

    if (record.kind === 'task-state') {
      const text = pickWords(LOOP_KINDS.taskState, opened)?.text ?? null;

      if (text !== null) {
        messages.push({
          role: 'user',
          text: frameRecord(record, 'task-state', text),
        });
      }
    }

    if (record.kind === 'heads-up') {
      const text = pickWords(LOOP_KINDS.headsUp, opened)?.text ?? null;

      if (text !== null) {
        messages.push({
          role: 'user',
          text: frameRecord(record, 'compaction', text),
        });
      }
    }

    if (record.kind === 'context') {
      const text = renderContext(opened);

      if (text !== null) {
        messages.push({ role: 'user', text: frameRecord(record, 'context', text) });
      }
    }

    if (record.kind === 'message') {
      const message = pickWords(LOOP_KINDS.message, opened)?.message;

      if (message === undefined) {
        messages.push(buildTextAnswer('(You no longer have this answer: it was forgotten.)'));
        continue;
      }

      for (const ref of record.toolUses) {
        toolUseNames.set(ref.id, ref.name);
      }

      const own = record.seq < openedSeq ? dropReasoning(message) : message;

      const restored = restoreToolUseInputs(own, (toolUseID) =>
        findInput(record.eventID, toolUseID),
      );

      const answer =
        record.seq < openedSeq || record.contextTokens === null
          ? restored
          : { ...restored, contextTokens: record.contextTokens };

      messages.push(answer);
    }

    if (record.kind === 'tool-use-ended' && record.outcome !== 'stopped') {
      const name = toolUseNames.get(record.toolUseID);

      if (name !== undefined) {
        const loads = pickNewLoads(
          pickWords(LOOP_KINDS.toolUseEnded, opened)?.loads ?? [],
          sentTools,
        );

        messages.push(buildResult({ record, name, loads }, opened, plan));

        for (const tool of loads) {
          sentTools.add(tool.name);
        }
      }
    }
  }

  messages.push(...buildNotice(plan.notices?.get(null), plan.zone));

  if (compaction !== undefined) {
    messages.push({ role: 'user', text: compaction.instruction });
  }

  return messages;
}

// The notice goes right before the request that first left the pictures out, so what comes before it reads
// from the prompt cache on each later one. Its ID is its own, beside that of the record it follows.
function buildNotice(notice: PictureNotice | undefined, openedZone: string): ModelMessage[] {
  if (notice === undefined) {
    return [];
  }

  const anchor = notice.anchor;

  // A tool's result keeps no zone of its own.
  const zone = ('zone' in anchor ? anchor.zone : null) ?? openedZone;

  const text = frameSystemMessage({
    type: 'pictures',
    blockID: `${toBlockID(anchor.eventID)}-c`,
    at: formatMessageTime(anchor.atMs, zone, anchor.atMs),
    body: renderPictureNotice(notice),
  });

  return [{ role: 'user', text }];
}

// The blocks of a context record beside those that lead the transcript, or null when it has none.
function renderContext(opened: Opened | undefined): string | null {
  const blocks = collectBlocks(opened).filter(
    (block) => block.opensAs === undefined && block.text !== '',
  );

  return blocks.length === 0
    ? null
    : blocks.map((block) => `## ${block.title}\n\n${block.text}`).join('\n\n');
}

// Reasoning and signatures go back only to the provider and model that wrote them. The same model may
// answer at two providers, so its name can't tell them apart.
function dropReasoning(message: AnswerMessage): AnswerMessage {
  return {
    ...message,
    content: message.content.flatMap((block) => {
      if (block.type === 'reasoning') {
        return [];
      }

      const { signature: _, ...unsigned } = block;

      return [unsigned];
    }),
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

type ToolUseEnded = Extract<LoopRecord, { kind: 'tool-use-ended' }>;

interface ResultFacts {
  readonly record: ToolUseEnded;
  readonly name: string;

  // The tools that the request holds from this result on.
  readonly loads: readonly ToolSpec[];
}

// The pictures of a result need no marker, so only one that the request doesn't carry leaves its own.
function buildResult(
  facts: ResultFacts,
  opened: Opened | undefined,
  plan: RequestPlan,
): ModelMessage {
  const record = facts.record;
  const toolUseID = record.toolUseID;
  const name = facts.name;
  const result = parseOpened(LOOP_KINDS.toolUseEnded, opened);

  if (result?.kind !== 'present') {
    return {
      role: 'result',
      toolUseID,
      name,
      isError: false,
      text:
        result?.kind === 'damaged' ? '(This result could not be opened.)' : FORGOTTEN_RESULT_TEXT,
    };
  }

  const markers = collectFileMarkers({
    eventID: record.eventID,
    blockID: toBlockID(record.eventID),
    kept: record.pictures === undefined ? {} : { pictures: record.pictures },
    request: plan.files,
  });

  const shown = collectShownPictures(markers, plan.files);

  const lines = new Set(shown.map((picture) => picture.marker));

  const missing = markers.flatMap((marker) => (lines.has(marker.line) ? [] : [marker.line]));
  const pictures = shown.map((picture) => ({ mediaType: picture.mediaType, data: picture.data }));

  return {
    role: 'result',
    toolUseID,
    name,
    isError: result.payload.isError,
    text: [result.payload.text, ...missing].join('\n'),
    ...(pictures.length === 0 ? {} : { pictures }),
    ...(facts.loads.length === 0 ? {} : { loads: facts.loads }),
  };
}

interface RecentExchanges {
  readonly messages: readonly ModelMessage[];

  // The seq of the oldest record that the messages show, or null when they show none.
  readonly fromSeq: number | null;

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
  let fromSeq: number | null = null;

  for (const record of records.toReversed()) {
    const message = buildRecentMessage(record, payloads.get(record.eventID), plan);

    if (message === null) {
      continue;
    }

    const tokens = Math.ceil(pickMessageText(message).length / 4);

    if (usedTokens + tokens > budgetTokens) {
      return { messages: recent, fromSeq, isCut: true };
    }

    usedTokens += tokens;
    fromSeq = record.seq;

    recent.unshift(message);
  }

  return { messages: recent, fromSeq, isCut: false };
}

function buildRecentMessage(
  record: LoopRecord,
  opened: Opened | undefined,
  frame: InputFrame,
): ModelMessage | null {
  if (record.kind === 'input' && opened?.kind === 'present') {
    return { role: 'user', text: renderInput(record, opened, frame) };
  }

  // The words alone, because a tool use whose result is not sent makes the request invalid.
  if (record.kind === 'message') {
    const answer = pickWords(LOOP_KINDS.message, opened)?.message;
    const text = answer === undefined ? '' : collectAnswerText(answer);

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
