import type { ReadTx } from '@heynixie/kernel';
import { StepOverError } from '@heynixie/threads';
import type { ContextBlock, ContextQuery, ContextSource } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { collectGivenSources } from './collect-given-sources.ts';
import { collectUnmatchedInputs } from './collect-unmatched-inputs.ts';
import { findFreshStart } from './find-fresh-start.ts';
import { pickMarkIssue } from './pick-mark-issue.ts';
import { collectOpenTurn } from './pick-step.ts';
import { runUntilInterrupted } from './run-until-interrupted.ts';
import type { Moved, StepRun } from './types.ts';
import { waitForAbort } from './wait-for-abort.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Asks each context reader once for each batch of messages the turn reads. A reader that fails
// leaves a block that says so, so the model never takes a missing memory for an empty one.
export async function runContextRead(run: StepRun, turnID: string): Promise<Moved> {
  const text = await run.ctx.read((tx) => readUnmatchedText(tx, run.records));

  const opening = run.records.findLast(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const query: ContextQuery = {
    threadID: run.thread.threadID,
    text,
    epoch: (opening ?? findFreshStart(run.records))?.eventID ?? 'start',
    ...collectGivenSources(run.records),
    contextWindow: run.runtime.model?.contextWindow ?? 0,
    act: run.runtime.readContextAct(run.thread),
  };

  const blocks = await runUntilInterrupted(run, turnID, (interrupted) =>
    Promise.race([
      readAllBlocks(run.runtime.context, query, AbortSignal.any([run.ctx.signal, interrupted])),
      waitForAbort(interrupted).then(() => null),
    ]),
  );

  if (blocks === null) {
    return 'continue';
  }

  const sources = blocks.flatMap((block) => block.sources);
  const marks = blocks.flatMap((block) => block.marks ?? []);

  // The marks commit with the blocks they describe, so a source never counts an item as given that
  // the record lost, and a forget that erases the record drops its marks.
  await writeLoopEvent(run, LOOP_KINDS.context, {
    clear: {
      turnID,
      sources: sources.map((source) => ({ type: source.type, id: source.id })),
      marks,
    },
    payload: { blocks: blocks.map((block) => ({ title: block.title, text: block.text })) },
    references: sources.map((target) => ({ role: 'copies', target })),
  });

  return 'continue';
}

async function readUnmatchedText(
  tx: ReadTx<LoopScope>,
  records: readonly LoopRecord[],
): Promise<string> {
  const turn = collectOpenTurn(records)?.records ?? [];
  const inputs = collectUnmatchedInputs(turn).filter((record) => !record.erased);

  const opened = await tx.readPayloads(inputs.map((record) => record.eventID));

  const texts = inputs.map((record) => {
    const payload = opened.get(record.eventID);
    const text = payload?.kind === 'present' ? payload.payload['text'] : undefined;

    return typeof text === 'string' ? text : '';
  });

  return texts.join('\n\n');
}

async function readAllBlocks(
  sources: readonly ContextSource[],
  query: ContextQuery,
  signal: AbortSignal,
): Promise<readonly ContextBlock[]> {
  const blocks: ContextBlock[] = [];

  for (const readContext of sources) {
    blocks.push(...(await readBlocks(readContext, query, signal)));
  }

  return blocks;
}

// A reader that fails, or marks a block wrongly, gives one block that says its part failed.
async function readBlocks(
  readContext: ContextSource,
  query: ContextQuery,
  signal: AbortSignal,
): Promise<readonly ContextBlock[]> {
  try {
    const blocks = await readContext(query, signal);

    const issue = pickMarkIssue(blocks.flatMap((block) => block.marks ?? []));

    return issue === null ? blocks : buildFailedBlocks(issue);
  } catch (error) {
    if (error instanceof StepOverError) {
      throw error;
    }

    const detail = error instanceof Error ? error.message : String(error);

    return buildFailedBlocks(detail);
  }
}

function buildFailedBlocks(detail: string): ContextBlock[] {
  return [
    {
      title: 'Context that could not be read',
      text: `Part of your context failed to load: ${detail}`,
      sources: [],
    },
  ];
}
