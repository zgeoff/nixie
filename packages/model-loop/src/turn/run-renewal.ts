import type { JsonObject } from '@heynixie/core';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { Thread, ThreadMessage } from '../types.ts';
import { pickHistoryAnchor } from './pick-history-anchor.ts';
import { pickHistoryEnd } from './pick-history-end.ts';
import { pickRecentMessages } from './pick-recent-messages.ts';
import type { HistoryEnd } from './pick-recent-messages.ts';
import type { Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Opens a cleared transcript with the thread's recent messages as the thread holds them now, so a
// forgotten message is gone and every other one is back. The renewal copies each message it holds,
// so forgetting one erases it.
export async function runRenewal(run: StepRun): Promise<Moved> {
  const anchor = pickHistoryAnchor(run.records);
  const end = pickHistoryEnd(run.records);
  const messages = end === null ? [] : await readThreadMessages(run.thread, anchor, end);

  if (messages === null) {
    return 'wait';
  }

  const recent = pickRecentMessages(messages, end, run.runtime.settings.recentTokens);
  const sources = recent.map((message) => ({ type: message.source.type, id: message.source.id }));

  writeLoopEvent(run, LOOP_KINDS.renewed, {
    open: {
      reason: run.records.findLast((record) => record.kind === 'cleared')?.reason ?? 'forget',
      afterMessageID: anchor,
      sources,
      untracedSummaries: countUntracedSummaries(run.records),
    },
    payload: { messages: recent.map((message) => toHistoryItem(message)) },
    references: sources.map((target) => ({ role: 'copies', target })),
  });

  return 'continue';
}

const PAGE_LIMIT = 100;

// Pages after the anchor until a page holds the end or the thread runs out. Null while the thread
// is unavailable.
async function readThreadMessages(
  thread: Thread,
  anchor: string | null,
  end: HistoryEnd,
): Promise<ThreadMessage[] | null> {
  const messages: ThreadMessage[] = [];
  let after = anchor;
  let isDone = false;

  while (!isDone) {
    const page = await thread.read(after, PAGE_LIMIT);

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

// The summaries each clear since the last renewal dropped as untraced.
function countUntracedSummaries(records: readonly LoopRecord[]): number {
  const renewed = records.findLast((record) => record.kind === 'renewed');

  return records
    .filter((record) => record.kind === 'cleared' && record.seq > (renewed?.seq ?? 0))
    .reduce((sum, record) => sum + (record.kind === 'cleared' ? record.untracedSummaries : 0), 0);
}

function toHistoryItem(message: ThreadMessage): JsonObject {
  const item: Record<string, string | number> = {
    from: message.from,
    atMs: message.atMs,
    text: message.text ?? '',
  };

  if (message.sender !== undefined) {
    item['sender'] = message.sender;
  }

  return item;
}
