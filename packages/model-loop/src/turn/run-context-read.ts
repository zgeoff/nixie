import type { WriteTx } from '@heynixie/core';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { ContextBlock } from '../types.ts';
import { collectGivenSources } from './collect-given-sources.ts';
import type { Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Asks each context reader once per turn. A reader that fails leaves a block that says so, so the
// model never takes a missing memory for an empty one.
export async function runContextRead(run: StepRun, turnID: string): Promise<Moved> {
  const text = run.ctx.transaction((tx) => readTurnText(tx, run.records, turnID));

  const opening = run.records.findLast(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const query = {
    threadID: run.thread.threadID,
    text,
    epoch: opening === undefined ? 'start' : opening.eventID,
    given: collectGivenSources(run.records),
  };

  const blocks: ContextBlock[] = [];

  for (const readContext of run.runtime.context) {
    try {
      blocks.push(...(await readContext(query, run.ctx.signal)));
    } catch (error) {
      blocks.push({
        title: 'Context that could not be read',
        text: `Part of your context failed to load: ${error instanceof Error ? error.message : String(error)}`,
        sources: [],
      });
    }
  }

  const sources = blocks.flatMap((block) => block.sources);

  writeLoopEvent(run, LOOP_KINDS.context, {
    open: { turnID, sources: sources.map((source) => ({ type: source.type, id: source.id })) },
    payload: { blocks: blocks.map((block) => ({ title: block.title, text: block.text })) },
    references: sources.map((target) => ({ role: 'copies', target })),
  });

  return 'continue';
}

function readTurnText(tx: WriteTx, records: readonly LoopRecord[], turnID: string): string {
  return records
    .filter((record) => record.kind === 'input' && record.turnID === turnID && !record.erased)
    .map((record) => {
      const opened = tx.readPayload(record.eventID);
      const text = opened.kind === 'present' ? opened.payload['text'] : undefined;

      return typeof text === 'string' ? text : '';
    })
    .join('\n\n');
}
