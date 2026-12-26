import type { ReadTx } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';
import { dropErasedTranscript } from '../state/drop-erased-transcript.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import { collectOpenTurn } from '../turn/pick-step.ts';
import type { LoopScope } from '../types.ts';
import { collectCalls } from './collect-calls.ts';
import { readCallWords } from './read-call-words.ts';
import type { ThreadToolUses, ToolUseQuery } from './types.ts';

const MOST_CALLS = 200;

// What a model did on a thread, for a feature that the distribution hands this read. It reads past a
// summary and a fresh start, and opens the words of only the calls it returns.
export async function readThreadToolUses(
  tx: ReadTx<LoopScope>,
  query: ToolUseQuery,
  scrubText: (text: string) => string,
): Promise<ThreadToolUses> {
  const stored = await readThreadRecords(tx, query.threadID);

  const records = dropErasedTranscript(stored);
  const turn = collectOpenTurn(records);
  const started = turn?.records.find((record) => record.kind === 'input');
  const all = collectCalls(records);
  const limit = Math.max(0, Math.min(query.limit, MOST_CALLS));

  const picked = match(query)
    .with({ actionID: P.string }, (asked) =>
      all.filter((call) => call.ended?.actionID === asked.actionID).slice(0, limit),
    )
    .with({ turn: 'open' }, () => {
      // One reply can queue several calls. Only the one that started is running.
      const running = turn?.records.findLast((record) => record.kind === 'tool-use-started');

      const ofTurn = all.filter(
        (call) =>
          call.input.turnID === turn?.turnID &&
          (call.ended !== null ||
            (running !== undefined &&
              running.seq > call.input.seq &&
              running.toolUseID === call.input.toolUseID)),
      );

      return ofTurn.slice(Math.max(0, ofTurn.length - limit));
    })
    .with({ fromSeq: P.number }, (asked) =>
      all
        .filter(
          (call) =>
            call.input.seq <= asked.toSeq && (call.ended?.seq ?? call.input.seq) >= asked.fromSeq,
        )
        .slice(0, limit),
    )
    .exhaustive();

  const words = await readCallWords(tx, picked, scrubText);

  return {
    turn:
      turn === null || started === undefined
        ? null
        : { turnID: turn.turnID, startedAtMs: started.atMs, startedSeq: started.seq },
    calls: picked.map((call, index) => ({
      seq: call.input.seq,
      turnID: call.input.turnID,
      atMs: call.input.atMs,
      name: call.name,
      actionID: call.ended?.actionID ?? null,
      outcome: call.ended?.outcome ?? null,
      input: words[index]?.input ?? null,
      result: words[index]?.result ?? null,
    })),
  };
}
