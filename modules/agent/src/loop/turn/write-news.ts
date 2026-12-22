import type { PastHold, WriteTx } from '@heynixie/kernel';
import { EVENTS_TYPE, LOOP_KINDS, SILENT_END_NAME } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectNews } from './collect-news.ts';
import type { ToldNews } from './collect-news.ts';
import { collectRetriedTurns } from './collect-retried-turns.ts';
import { isSandboxFailure } from './is-sandbox-failure.ts';
import { toNewsWords } from './to-news-words.ts';
import type { Definitions, StepRun, UnreadMessage } from './types.ts';

export interface NewTurn {
  readonly turnID: string;
  readonly messages: readonly UnreadMessage[];
}

// Tells the turn what happened outside the conversation, in the transaction that keeps its messages,
// so each event is told once. The first record of a thread that lasts says nothing, and only holds what
// later news is compared with.
export async function writeNews(
  tx: WriteTx<LoopScope>,
  run: StepRun,
  turn: NewTurn,
  definitions: Definitions,
): Promise<void> {
  const step = run.thread.step;
  const start = step.start;

  const told = await readToldNews(tx, run.allRecords);

  const retried = step.isLasting ? await readRetried(tx, run.records) : [];
  const persona = tx.fingerprint(definitions.system);

  // The silent end comes with every thread, so it is never news.
  const tools = definitions.tools
    .map((tool) => tool.name)
    .filter((name) => name !== SILENT_END_NAME);

  const dueAtMs = collectDueTimes(run.records, turn);
  const events = turn.messages.filter((message) => message.messageType === EVENTS_TYPE);

  const news = collectNews({
    told,
    start,
    persona,
    tools,
    events,
    dueAtMs,
    holds: await readHolds(tx, run, dueAtMs),
    retried,
    timeZone: run.runtime.timeZone,
    isLasting: step.isLasting,
    runsWhileHeld: step.runsWhileHeld,
  });

  const isCompared = !step.isLasting || told?.version === start.version;

  if (isCompared && news.items.length === 0) {
    return;
  }

  await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.news, {
    clear: {
      turnID: turn.turnID,
      version: start.version,
      persona,
      ...(news.outageToMs === null ? {} : { outageToMs: news.outageToMs }),
    },
    payload: {
      tools,
      items: news.items.map((item) => toNewsWords(item)),
    },
    references: events.flatMap((event) => [
      { role: 'copies', target: event.source },
      { role: 'quotes', target: event.source },
    ]),
  });
}

async function readToldNews(
  tx: WriteTx<LoopScope>,
  records: readonly LoopRecord[],
): Promise<ToldNews | null> {
  const last = records.findLast((record) => record.kind === 'news');

  if (last?.kind !== 'news') {
    return null;
  }

  const opened = await tx.readPayload(last.eventID);

  const tools = opened.kind === 'present' ? opened.payload['tools'] : undefined;

  return {
    version: last.version,
    persona: last.persona,
    outageToMs: last.outageToMs,
    tools: Array.isArray(tools)
      ? tools.filter((tool: unknown): tool is string => typeof tool === 'string')
      : [],
  };
}

// The model reads why only when the sandbox failed. A provider's own error would read as if somebody
// in the conversation had said it.
async function readRetried(tx: WriteTx<LoopScope>, records: readonly LoopRecord[]) {
  const retried = collectRetriedTurns(records);

  const opened = await tx.readPayloads(
    retried.flatMap((end) => (isSandboxFailure(end.error) ? [end.eventID] : [])),
  );

  return retried.map((end) => {
    const payload = opened.get(end.eventID);
    const detail = payload?.kind === 'present' ? payload.payload['detail'] : undefined;

    return { atMs: end.atMs, detail: typeof detail === 'string' ? detail : null };
  });
}

// When each message that wakes the thread was due, and when the turn took each it already holds.
function collectDueTimes(records: readonly LoopRecord[], turn: NewTurn): readonly number[] {
  const due = turn.messages.flatMap((message) =>
    message.wakesAtMs === null || message.text === null
      ? []
      : [message.dueAtMs ?? message.wakesAtMs],
  );

  const taken = records.flatMap((record) =>
    record.kind === 'input' && !record.wake && record.turnID === turn.turnID ? [record.atMs] : [],
  );

  return [...due, ...taken].toSorted((left, right) => left - right);
}

// The holds lifted since something waited for the thread, and since it last read what came, which was
// told of every hold before.
async function readHolds(
  tx: WriteTx<LoopScope>,
  run: StepRun,
  dueAtMs: readonly number[],
): Promise<readonly PastHold[]> {
  const [waitingSinceMs] = dueAtMs;

  if (waitingSinceMs === undefined) {
    return [];
  }

  const toldAtMs = run.allRecords.findLast((record) => record.kind === 'input')?.atMs ?? 0;

  const holds = await tx.readPastHolds(
    run.thread.capability.cause,
    Math.max(toldAtMs, waitingSinceMs),
  );

  return holds;
}
