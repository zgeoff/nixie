import type { WriteTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { collectNews } from './collect-news.ts';
import type { ToldNews } from './collect-news.ts';
import { collectRetriedTurns } from './collect-retried-turns.ts';
import type { ProcessStart, StepRun, UnreadMessage } from './types.ts';

export interface NewTurn {
  readonly turnID: string;
  readonly messages: readonly UnreadMessage[];
}

// Tells the turn what happened outside the conversation, in the transaction that keeps its messages,
// so each event is told once. The first record says nothing, and only holds what later news is
// compared with.
export async function writeNews(
  tx: WriteTx<LoopScope>,
  run: StepRun,
  start: ProcessStart,
  turn: NewTurn,
): Promise<void> {
  const told = await readToldNews(tx, run.allRecords);
  const retried = await readRetried(tx, run.records);

  const persona = tx.fingerprint(run.thread.system ?? run.runtime.system);
  const tools = run.surface.specs().map((spec) => spec.name);

  const taken = run.records.filter(
    (record) => record.kind === 'input' && !record.wake && record.turnID === turn.turnID,
  );

  const items = collectNews({
    told,
    start,
    persona,
    tools,
    messages: turn.messages,
    takenAtMs: taken.map((record) => record.atMs),
    retried,
    timeZone: run.runtime.timeZone,
  });

  if (told?.version === start.version && items.length === 0) {
    return;
  }

  const outageToMs = items.some((item) => item.isLiveOnly)
    ? (start.outage?.toMs ?? null)
    : (told?.outageToMs ?? null);

  await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.news, {
    clear: {
      turnID: turn.turnID,
      version: start.version,
      persona,
      ...(outageToMs === null ? {} : { outageToMs }),
    },
    payload: {
      tools,
      items: items.map((item) => ({
        atMs: item.atMs,
        text: item.text,
        isLiveOnly: item.isLiveOnly,
      })),
    },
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
    retried.flatMap((end) => (end.error === 'guest' ? [end.eventID] : [])),
  );

  return retried.map((end) => {
    const payload = opened.get(end.eventID);
    const detail = payload?.kind === 'present' ? payload.payload['detail'] : undefined;

    return { atMs: end.atMs, detail: typeof detail === 'string' ? detail : null };
  });
}
