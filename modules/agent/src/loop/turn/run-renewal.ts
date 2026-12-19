import type { JsonObject } from '@heynixie/kernel';
import type { ThreadMessage, ThreadRead } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { readFileMarkers } from '../pictures/read-file-markers.ts';
import { toPlainSpans } from '../render/render-typed-text.ts';
import { toBlockID } from '../render/to-block-id.ts';
import type { LoopRecord, RenewalReason } from '../state/types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickHistoryAnchor } from './pick-history-anchor.ts';
import { pickHistoryEnd } from './pick-history-end.ts';
import { pickMessageTags } from './pick-message-tags.ts';
import { pickRecentMessages } from './pick-recent-messages.ts';
import type { HistoryEnd } from './pick-recent-messages.ts';
import type { Moved, StepRun } from './types.ts';

// Opens a new transcript with the thread's recent messages as the thread holds them now, so a
// forgotten message is gone and every other one is back. The renewal copies each message it holds,
// so forgetting one erases it, and the next request renews again.
export async function runRenewal(run: StepRun, reason: RenewalReason): Promise<Moved> {
  const anchor = pickHistoryAnchor(run.records);
  const end = pickHistoryEnd(run.records);
  const past = end === null ? [] : await readThreadMessages(run, anchor, end);

  if (past === null) {
    return 'recheck';
  }

  const messages = dropEarlierTranscripts(run.records, past);
  const recent = pickRecentMessages(messages, end, run.runtime.settings.recentTokens);
  const sources = recent.map((message) => ({ type: message.source.type, id: message.source.id }));

  const marked = new Map<string, readonly string[]>();

  for (const message of recent) {
    const markers = await readFileMarkers(run.runtime.files, run.thread.threadID, message);

    marked.set(message.messageID, markers);
  }

  await run.ctx.write(async (tx) => {
    const items = recent.map((message) =>
      toHistoryItem(message, marked.get(message.messageID) ?? [], () => tx.newID()),
    );

    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.renewed, {
      clear: { reason, afterMessageID: anchor, sources },
      payload: { messages: items },
      references: sources.map((target) => ({ role: 'copies', target })),
    });
  });

  return 'continue';
}

const PAGE_LIMIT = 100;

// Pages after the anchor until a page holds the end or the thread runs out. Null while the thread
// is unavailable.
async function readThreadMessages(
  run: StepRun,
  anchor: string | null,
  end: HistoryEnd,
): Promise<ThreadMessage[] | null> {
  const messages: ThreadMessage[] = [];
  let after = anchor;
  let isDone = false;

  while (!isDone) {
    const pageAfter = after;

    const page: ThreadRead =
      run.thread.inbox === undefined
        ? await run.ctx.write((tx) => run.thread.read(tx.wired, pageAfter, PAGE_LIMIT))
        : {
            kind: 'messages',
            messages: await run.thread.inbox.readPast(pageAfter, PAGE_LIMIT),
          };

    if (page.kind === 'unavailable') {
      return null;
    }

    messages.push(...page.messages);

    const last = page.messages.at(-1);

    isDone =
      last === undefined ||
      page.messages.length < PAGE_LIMIT ||
      page.messages.some((message) => message.messageID === end.messageID);

    after = last?.messageID ?? after;
  }

  return messages;
}

// A transcript that started afresh holds nothing the thread heard or said before its first message.
function dropEarlierTranscripts(
  records: readonly LoopRecord[],
  messages: readonly ThreadMessage[],
): readonly ThreadMessage[] {
  const [start] = records;
  const first = records.find((record) => record.kind === 'input' && !record.wake);

  if (
    start?.kind !== 'cleared' ||
    start.reason !== 'fresh' ||
    first?.kind !== 'input' ||
    first.wake
  ) {
    return messages;
  }

  const index = messages.findIndex((message) => message.messageID === first.messageID);

  return index === -1 ? [] : messages.slice(index);
}

// A delivered message gets its block ID now, from the host's ID source, so every request that
// carries the renewal sends the same bytes.
function toHistoryItem(
  message: ThreadMessage,
  markers: readonly string[],
  newID: () => string,
): JsonObject {
  return {
    from: message.from,
    atMs: message.atMs,
    text: message.text ?? '',
    ...(markers.length === 0 ? {} : { markers: [...markers] }),
    ...(message.sender === undefined ? {} : { sender: message.sender }),
    ...(message.sessionLabel === undefined ? {} : { sessionLabel: message.sessionLabel }),
    ...(message.zone === undefined ? {} : { zone: message.zone }),
    ...(message.pasted === undefined
      ? {}
      : { pasted: toPlainSpans(message.pasted), spanID: toBlockID(newID()) }),
    ...pickMessageTags(message),
    ...(message.from === 'sender' ? { blockID: toBlockID(newID()) } : {}),
  };
}
