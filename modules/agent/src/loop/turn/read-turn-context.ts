import type { ReadTx } from '@heynixie/kernel';
import { StepOverError } from '@heynixie/threads';
import { toSettledResult } from '@zgeoff/std';
import type { ContextBlock, ContextQuery, ContextSource } from '../../types.ts';
import { CONTEXT_WAIT_MS, LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { buildContextQuery } from './build-context-query.ts';
import { buildFailedBlocks } from './build-failed-blocks.ts';
import { collectUnmatchedInputs } from './collect-unmatched-inputs.ts';
import { pickShownItemIssue } from './pick-shown-item-issue.ts';
import { collectOpenTurn } from './pick-step.ts';
import { pickWords } from './pick-words.ts';
import { runUntilInterrupted } from './run-until-interrupted.ts';
import type { ReadBlock, Reference, StepRun, TurnContext } from './types.ts';
import { waitForAbort } from './wait-for-abort.ts';

// Asks each context reader once for each batch of messages the turn reads, and as a transcript opens.
// It returns null once an interrupt cut the read. A reader that fails leaves a block that says so, so the
// model never takes a missing memory for an empty one.
export async function readTurnContext(
  run: StepRun,
  turnID: string,
  opening: ContextQuery['opening'],
): Promise<TurnContext | null> {
  const turn = collectOpenTurn(run.records)?.records ?? [];
  const inputs = collectUnmatchedInputs(turn).filter((record) => !record.erased);

  const read = await run.ctx.read((tx) => readInputs(tx, inputs));

  const asked = { text: read.text, changed: read.changed, opening };

  const blocks = await runUntilInterrupted(run, turnID, (interrupted) =>
    Promise.race([
      readAllBlocks(run, asked, AbortSignal.any([run.ctx.signal, interrupted])),
      waitForAbort(interrupted).then(() => null),
    ]),
  );

  return blocks === null ? null : { inputs, blocks, repeated: read.repeated };
}

interface ReadInputs
  extends Pick<ContextQuery, 'text' | 'changed'>, Pick<TurnContext, 'repeated'> {}

// The words of the messages, and what the late results among them say was changed.
async function readInputs(
  tx: ReadTx<LoopScope>,
  inputs: readonly LoopRecord[],
): Promise<ReadInputs> {
  const opened = await tx.readPayloads(inputs.map((record) => record.eventID));

  const read = inputs.map((record) => ({
    record,
    words: pickWords(LOOP_KINDS.input, opened.get(record.eventID)),
  }));

  return {
    text: read.map((one) => one.words?.text ?? '').join('\n\n'),
    changed: read.flatMap((one) => one.words?.changed ?? []),
    repeated: read.flatMap((one) =>
      one.words?.changed === undefined ? [] : collectRepeated(one.record),
    ),
  };
}

// The message of a late result, in the roles that its own record has, so whatever erases that record
// erases a block that quotes the change.
function collectRepeated(record: LoopRecord): readonly Reference[] {
  if (record.kind !== 'input' || record.wake) {
    return [];
  }

  return [
    { role: 'copies', target: record.source },
    { role: 'quotes', target: record.source },
  ];
}

async function readAllBlocks(
  run: StepRun,
  asked: Pick<ContextQuery, 'text' | 'changed' | 'opening'>,
  signal: AbortSignal,
): Promise<readonly ReadBlock[]> {
  const all: ReadBlock[] = [];

  // Each reader sees the commits of the ones before it. A forget during an earlier read
  // must not discard a later reader's fresh context.
  for (const reader of run.runtime.context) {
    if (signal.aborted) {
      break;
    }

    const startSeq = await run.ctx.read((tx) => tx.readHeadSeq());

    const over = new AbortController();

    const combined = AbortSignal.any([signal, over.signal]);
    const query = buildContextQuery(run, asked, combined);

    const waitForLimit = async () => {
      await toSettledResult(run.runtime.sleep(CONTEXT_WAIT_MS, combined));

      return buildFailedBlocks('a context reader took too long');
    };

    try {
      const blocks = await Promise.race([readBlocks(reader, query, combined), waitForLimit()]);

      all.push(...blocks.map((block) => ({ block, startSeq })));
    } finally {
      over.abort();
    }
  }

  return all;
}

// A reader that fails, or marks a block wrongly, gives one block that says its part failed.
async function readBlocks(
  readContext: ContextSource,
  query: ContextQuery,
  signal: AbortSignal,
): Promise<readonly ContextBlock[]> {
  try {
    const blocks = await readContext(query, signal);

    const issue = pickShownItemIssue(blocks.flatMap((block) => block.shownItems ?? []));

    return issue === null ? blocks : buildFailedBlocks(issue);
  } catch (error) {
    if (error instanceof StepOverError) {
      throw error;
    }

    const detail = error instanceof Error ? error.message : String(error);

    return buildFailedBlocks(detail);
  }
}
