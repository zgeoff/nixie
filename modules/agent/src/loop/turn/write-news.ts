import type { PastHold, ReadTx, WriteTx } from '@heynixie/kernel';
import { EVENTS_TYPE, LOOP_KINDS } from '../constants.ts';
import type { NewsItem } from '../render/render-news.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectLeftBehind } from './collect-left-behind.ts';
import { collectNews } from './collect-news.ts';
import type { ToldNews } from './collect-news.ts';
import { collectOfferedNames } from './collect-offered-names.ts';
import { collectRetriedTurns } from './collect-retried-turns.ts';
import { collectToldHolds } from './collect-told-holds.ts';
import { isSandboxFailure } from './is-sandbox-failure.ts';
import { pickRestore } from './pick-restore.ts';
import type { Restore } from './pick-restore.ts';
import { pickTurnRoom } from './pick-turn-room.ts';
import { pickWords } from './pick-words.ts';
import { readToldTools } from './read-told-tools.ts';
import { toNewsWords } from './to-news-words.ts';
import type { Definitions, StepRun, UnreadMessage } from './types.ts';

export interface NewTurn {
  readonly turnID: string;
  readonly messages: readonly UnreadMessage[];

  // Every message that waited as the turn took its own, those too. A hold is told once, at the first
  // turn after it, so it counts one that it kept back and that the turn had no room for.
  readonly unread: readonly UnreadMessage[];

  // When the turn opened, for one that a restore cut. Its model hears of that also on a thread that
  // works for a run.
  readonly cutOpenedAtMs?: number;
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
  const told = pickToldNews(run.allRecords);
  const retried = step.isLasting ? await readRetried(tx, run.records) : [];
  const persona = definitions.persona === null ? null : tx.fingerprint(definitions.persona);
  const tools = collectOfferedNames(definitions);

  const toldTools = await readToldTools(tx, run.allRecords);

  const waited = collectWaited(run.allRecords, turn.unread);
  const dueAtMs = collectDueTimes(run.records, turn, waited);
  const events = turn.messages.filter((message) => message.messageType === EVENTS_TYPE);

  const pastHolds = await readPastHolds(tx, run);

  const openedAtMs = turn.cutOpenedAtMs ?? (step.isLasting ? step.openedAtMs : null);
  const restore = openedAtMs === null ? null : await readRestore(tx, run.thread.cause, openedAtMs);

  const news = collectNews({
    told,
    start,
    persona,
    tools,
    toldTools,
    nowMs: tx.nowMs,
    events,
    dueAtMs,
    holds: collectToldHolds({
      holds: pastHolds,
      records: run.records,
      turnID: turn.turnID,
      messages: waited,
      runsWhileHeld: step.runsWhileHeld,
    }),
    restore,
    retried,
    timeZone: run.runtime.timeZone,
    isLasting: step.isLasting,
  });

  const isCompared = !step.isLasting || told?.version === start.version;

  if (isCompared && news.items.length === 0) {
    return;
  }

  const appendNews = (items: readonly NewsItem[], sources: readonly UnreadMessage[]) =>
    appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.news, {
      clear: {
        turnID: turn.turnID,
        zone: run.runtime.timeZone,
        version: start.version,
        ...(persona === null ? {} : { personaFingerprint: persona }),
        ...(news.outageToMs === null ? {} : { outageToMs: news.outageToMs }),
        ...(news.restoredCopyID === null ? {} : { restoredCopyID: news.restoredCopyID }),
      },
      payload: { tools, items: items.map((item) => toNewsWords(item)) },
      copies: sources.map((event) => event.source),
      references: sources.map((event) => ({ role: 'quotes', target: event.source })),
    });

  // A forget of an event erases the record that quotes it, so the restore gets a record of its own.
  const isRestoreNew = news.restoredCopyID !== (told?.restoredCopyID ?? null);
  const ownCount = isRestoreNew && events.length > 0 ? 1 : 0;

  if (ownCount > 0) {
    await appendNews(news.items.slice(0, ownCount), []);
  }

  await appendNews(news.items.slice(ownCount), events);
}

// Whether nixie was restored since the turn opened, and the thread's model has yet to hear so.
export async function readIsRestoreUntold(
  tx: ReadTx<LoopScope>,
  run: Pick<StepRun, 'thread' | 'allRecords'>,
  openedAtMs: number,
): Promise<boolean> {
  const restore = await readRestore(tx, run.thread.cause, openedAtMs);

  return restore !== null && restore.copyID !== pickToldNews(run.allRecords)?.restoredCopyID;
}

function pickToldNews(records: readonly LoopRecord[]): ToldNews | null {
  const last = records.findLast((record) => record.kind === 'news');

  if (last?.kind !== 'news') {
    return null;
  }

  return {
    version: last.version,
    persona: last.personaFingerprint,
    outageToMs: last.outageToMs,
    restoredCopyID: last.restoredCopyID,
  };
}

// The model reads why only when the sandbox failed. A provider's own error would read as if somebody
// in the conversation had said it.
async function readRetried(tx: WriteTx<LoopScope>, records: readonly LoopRecord[]) {
  const retried = collectRetriedTurns(records);

  const opened = await tx.readPayloads(
    retried.flatMap((end) => (isSandboxFailure(end.error) ? [end.eventID] : [])),
  );

  return retried.map((end) => ({
    atMs: end.atMs,
    detail: pickWords(LOOP_KINDS.requestEnded, opened.get(end.eventID))?.detail ?? null,
  }));
}

// The unread messages, where one that a full turn left behind is due from the end of that turn, though it
// wakes nobody: the next turn was to open for it.
function collectWaited(
  records: readonly LoopRecord[],
  unread: readonly UnreadMessage[],
): readonly UnreadMessage[] {
  const left = new Set(collectLeftBehind(unread, pickTurnRoom(records).leftBeforeSeq));

  const ended = records.findLast((record) => record.kind === 'turn-ended');

  return unread.map((message) =>
    left.has(message) && ended !== undefined
      ? { ...message, wakesAtMs: ended.atMs, dueAtMs: ended.atMs }
      : message,
  );
}

// When each message that wakes the thread was due, and when the turn took each it already holds.
function collectDueTimes(
  records: readonly LoopRecord[],
  turn: NewTurn,
  waited: readonly UnreadMessage[],
): readonly number[] {
  const due = waited.flatMap((message) =>
    message.wakesAtMs === null || message.text === null
      ? []
      : [message.dueAtMs ?? message.wakesAtMs],
  );

  const taken = records.flatMap((record) =>
    record.kind === 'input' && !record.wake && record.turnID === turn.turnID ? [record.atMs] : [],
  );

  return [...due, ...taken].toSorted((left, right) => left - right);
}

// The holds lifted since the thread last read a message, when it was told of every hold before.
function readPastHolds(tx: WriteTx<LoopScope>, run: StepRun): Promise<readonly PastHold[]> {
  const read = run.allRecords.findLast((record) => record.kind === 'input' && !record.wake);

  return tx.readPastHolds(run.thread.cause, read?.atMs ?? 0);
}

// Reads every hold that was lifted, because a message that waited for the resume is read after it.
async function readRestore(
  tx: ReadTx<LoopScope>,
  cause: StepRun['thread']['cause'],
  openedAtMs: number,
): Promise<Restore | null> {
  return pickRestore({
    holds: await tx.readHolds(),
    pastHolds: await tx.readPastHolds(cause, 0),
    openedAtMs,
  });
}
