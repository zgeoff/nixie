import type { JsonObject, ReadTx } from '@heynixie/kernel';
import type { ThreadMessage } from '../../types.ts';
import { EVENTS_TYPE, LOOP_KINDS } from '../constants.ts';
import type { NewsItem } from '../render/render-news.ts';
import { toBlockID } from '../render/to-block-id.ts';
import type { RenewalReason } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectEarlierMessageIDs } from './collect-earlier-message-ids.ts';
import { collectReplayedNews } from './collect-replayed-news.ts';
import { pickDeviceFacts } from './pick-device-facts.ts';
import { pickHistoryAnchor } from './pick-history-anchor.ts';
import { pickHistoryEnd } from './pick-history-end.ts';
import { pickMessageTags } from './pick-message-tags.ts';
import { pickNewsItems } from './pick-news-items.ts';
import { pickRecentMessages } from './pick-recent-messages.ts';
import type { HistoryEnd } from './pick-recent-messages.ts';
import { collectLostRecords, collectOpenTurn } from './pick-step.ts';
import { readCurrentWords } from './read-current-words.ts';
import { toNewsWords } from './to-news-words.ts';
import type { Moved, StepRun } from './types.ts';

// Opens a new transcript with the thread's recent messages as the thread holds them now, so a
// forgotten message is gone and every other one is back. The renewal copies each message it holds,
// so forgetting one erases it, and the next request renews again.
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

  const replayed = await readReplayedNews(run, recent[0]?.messageID, read);

  await run.ctx.write(async (tx) => {
    const current = await readCurrentWords(tx, recent);

    const kept = current.filter((message) => message.text !== null);
    const sources = kept.map((message) => ({ type: message.source.type, id: message.source.id }));
    const items = kept.map((message) => toHistoryItem(message, () => tx.newID()));

    const news = await readCurrentNews(tx, replayed);

    const newsSources = news.flatMap((item) => (item.source === undefined ? [] : [item.source]));

    await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.renewed, {
      clear: { reason, afterMessageID: anchor, sources },
      payload: {
        messages: items,
        ...(news.length === 0 ? {} : { news: news.map((item) => toNewsWords(item)) }),
      },
      references: [...sources, ...newsSources].flatMap((target) => [
        { role: 'copies', target },
        { role: 'quotes', target },
      ]),
    });
  });

  return 'continue';
}

// Words go when someone forgets them, and when a result nixie kept grows too old.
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
  messages: readonly ThreadMessage[],
): Promise<NewsItem[]> {
  const openTurnID = collectOpenTurn(run.records)?.turnID ?? null;
  const told = collectReplayedNews(run.records, oldestMessageID, openTurnID);

  const opened = await run.ctx.read((tx) => tx.readPayloads(told.map((record) => record.eventID)));

  return told
    .flatMap((record) => pickNewsItems(opened.get(record.eventID), 'items'))
    .filter((item) => !item.isLiveOnly)
    .map((item) => restoreSource(item, messages));
}

// A record may name no message for an event, as an earlier version of nixie wrote it. The thread's own
// event of that time names it, and an item that matches none is in nixie's own words.
function restoreSource(item: NewsItem, messages: readonly ThreadMessage[]): NewsItem {
  if (item.source !== undefined) {
    return item;
  }

  const events = messages.filter(
    (message) => message.messageType === EVENTS_TYPE && message.atMs === item.atMs,
  );

  const event = events.find((message) => message.text === item.text) ?? events[0];

  return event === undefined ? item : { ...item, source: event.source };
}

// A delivered message gets its block ID now, from the host's ID source, so every request that
// carries the renewal sends the same bytes.
function toHistoryItem(message: ThreadMessage, newID: () => string): JsonObject {
  return {
    from: message.from,
    atMs: message.atMs,
    text: message.text ?? '',
    ...(message.sender === undefined ? {} : { sender: message.sender }),
    ...pickMessageTags(message),
    ...pickDeviceFacts(message),
    ...(message.from === 'sender' ? { blockID: toBlockID(newID()) } : {}),
  };
}

// The items whose message still has its words. Ask in the transaction that copies them, since a forget
// erases only copies already kept.
async function readCurrentNews(
  tx: ReadTx<LoopScope>,
  items: readonly NewsItem[],
): Promise<readonly NewsItem[]> {
  const current: NewsItem[] = [];

  for (const item of items) {
    const source = item.source;
    const isErased = source === undefined ? false : await tx.readIsErased(source);

    if (!isErased) {
      current.push(item);
    }
  }

  return current;
}
