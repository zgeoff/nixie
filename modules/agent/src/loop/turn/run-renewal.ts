import type { JsonObject } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';
import { EVENTS_TYPE, LOOP_KINDS } from '../constants.ts';
import type { NewsItem } from '../render/render-news.ts';
import { toBlockID } from '../render/to-block-id.ts';
import { toFilesClear } from '../state/to-files-clear.ts';
import type { KeptFiles, RenewalReason } from '../state/types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectEarlierMessageIDs } from './collect-earlier-message-ids.ts';
import { collectReplayedNews } from './collect-replayed-news.ts';
import { pickCacheKey } from './pick-cache-key.ts';
import { pickDeviceFacts } from './pick-device-facts.ts';
import { pickHistoryAnchor } from './pick-history-anchor.ts';
import { pickHistoryEnd } from './pick-history-end.ts';
import { pickMessageTags } from './pick-message-tags.ts';
import { pickRecentMessages } from './pick-recent-messages.ts';
import type { HistoryEnd } from './pick-recent-messages.ts';
import { collectLostRecords, collectOpenTurn } from './pick-step.ts';
import { pickWords } from './pick-words.ts';
import { readKeptFiles } from './read-kept-files.ts';
import { toPastedPayload } from './to-pasted-payload.ts';
import type { Moved, StepRun } from './types.ts';

export async function runRenewal(run: StepRun, asked: RenewalReason): Promise<Moved> {
  const reason = asked === 'forget' ? await readLossReason(run) : asked;
  const anchor = pickHistoryAnchor(run.records);
  const end = pickHistoryEnd(run.records);
  const read = end === null ? [] : await readThreadMessages(run, anchor, end);
  const earlier = collectEarlierMessageIDs(run.records, run.allRecords);

  // The transcript tells of an event as news, and never as a message.
  const messages = read.filter(
    (message) => !earlier.has(message.messageID) && message.messageType !== EVENTS_TYPE,
  );

  const recent = pickRecentMessages(messages, end, run.runtime.settings.rebuildTokens);

  const news = await readReplayedNews(run, recent[0]?.messageID);

  const files = new Map<string, KeptFiles>();

  for (const message of recent) {
    const named = await readKeptFiles(run, message, false);

    files.set(message.messageID, named);
  }

  const oldKey = pickCacheKey(run.records, run.thread.threadID);

  await run.ctx.write(async (tx) => {
    const kept = recent.filter((message) => message.text !== null);
    const sources = kept.map((message) => ({ type: message.source.type, id: message.source.id }));

    const items = kept.map((message) =>
      toHistoryItem(message, files.get(message.messageID) ?? {}, () => tx.newID()),
    );

    await run.runtime.guests.giveUp(tx.wired, oldKey);

    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.renewed, {
      clear: {
        reason,
        afterMessageID: anchor,
        zone: run.runtime.timeZone,
        sourceRefs: sources,
        fileIDs: kept.flatMap((message) => {
          const selection = files.get(message.messageID);

          return [...(selection?.files ?? []), ...(selection?.pictures ?? [])].map(
            (file) => file.fileID,
          );
        }),
      },
      payload: {
        messages: items,
        ...(news.length === 0 ? {} : { news }),
      },
      references: sources.map((target) => ({ role: 'quotes', target })),
    });
  });

  await run.runtime.guests.close();

  return 'continue';
}

// An old result's expiry leaves a gap. A gap marked as a forget comes from an earlier release, or
// from a restored copy that lacked the record's key.
async function readLossReason(run: StepRun): Promise<RenewalReason> {
  const lostIDs = collectLostRecords(run.records).map((record) => record.eventID);

  const expired = await run.ctx.read((tx) => tx.readExpired(lostIDs));

  return lostIDs.length > 0 && lostIDs.every((eventID) => expired.has(eventID))
    ? 'expiry'
    : 'forget';
}

const PAGE_LIMIT = 100;

// Pages after the anchor until a page holds the end or the thread runs out.
async function readThreadMessages(
  run: StepRun,
  anchor: string | null,
  end: HistoryEnd,
): Promise<ThreadMessage[]> {
  const messages: ThreadMessage[] = [];
  let after = anchor;
  let isDone = false;

  while (!isDone) {
    const page = await run.thread.step.readPast(after, PAGE_LIMIT);

    messages.push(...page);

    const last = page.at(-1);

    isDone =
      last === undefined ||
      page.length < PAGE_LIMIT ||
      page.some((message) => message.messageID === end.messageID);

    after = last?.messageID ?? after;
  }

  return messages;
}

async function readReplayedNews(
  run: StepRun,
  oldestMessageID: string | undefined,
): Promise<NewsItem[]> {
  const openTurnID = collectOpenTurn(run.records)?.turnID ?? null;
  const told = collectReplayedNews(run.records, oldestMessageID, openTurnID);

  const opened = await run.ctx.read((tx) => tx.readPayloads(told.map((record) => record.eventID)));

  return told
    .flatMap((record) => pickWords(LOOP_KINDS.news, opened.get(record.eventID))?.items ?? [])
    .filter((item) => !item.isLiveOnly);
}

// A message with a block or a marker gets its block ID now, from the host's ID source, so every request that
// carries the renewal sends the same bytes.
function toHistoryItem(message: ThreadMessage, kept: KeptFiles, newID: () => string): JsonObject {
  const marked = { ...toPastedPayload(message), ...toFilesClear(kept) };
  const hasBlocks = message.from === 'sender' || Object.keys(marked).length > 0;

  return {
    from: message.from,
    atMs: message.atMs,
    text: message.text ?? '',
    ...(message.sender === undefined ? {} : { sender: message.sender }),
    ...pickMessageTags(message),
    ...pickDeviceFacts(message),
    ...(message.isSpoken === true ? { isSpoken: true } : {}),
    ...(message.isCutShort === true ? { isCutShort: true } : {}),
    ...marked,
    ...(hasBlocks ? { blockID: toBlockID(newID()) } : {}),
  };
}
