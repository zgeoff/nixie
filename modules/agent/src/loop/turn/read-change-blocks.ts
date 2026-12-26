import { StepOverError } from '@heynixie/threads';
import { toSettledResult } from '@zgeoff/std';
import type { Changed, ContextBlock, ContextQuery, ContextSource } from '../../types.ts';
import { buildContextQuery } from './build-context-query.ts';
import { pickShownItemIssue } from './pick-shown-item-issue.ts';
import { runUntilInterrupted } from './run-until-interrupted.ts';
import type { ReadBlock, StepRun } from './types.ts';
import { waitForAbort } from './wait-for-abort.ts';

// What the context sources give for what the thread's actions changed, or null once an interrupt cut the
// read. A source that is late or fails adds nothing, and the model hears nothing of it, since it asked
// for none of this.
export async function readChangeBlocks(
  run: StepRun,
  turnID: string,
  changed: readonly Changed[],
): Promise<readonly ReadBlock[] | null> {
  const query = buildContextQuery(run, { text: '', changed, opening: null });

  const startSeq = await run.ctx.read((tx) => tx.readHeadSeq());

  const blocks = await runUntilInterrupted(run, turnID, (interrupted) =>
    Promise.race([readInTime(run, query, interrupted), readNothingOnAbort(interrupted)]),
  );

  return blocks === null ? null : blocks.map((block) => ({ block, startSeq }));
}

// How long all the sources have together, so a change never holds up the answer for long.
const CHANGE_CONTEXT_MS = 3000;

async function readInTime(
  run: StepRun,
  query: ContextQuery,
  interrupted: AbortSignal,
): Promise<readonly ContextBlock[]> {
  const over = new AbortController();

  const signal = AbortSignal.any([run.ctx.signal, interrupted, over.signal]);

  const waitUntilLate = async () => {
    await toSettledResult(run.runtime.sleep(CHANGE_CONTEXT_MS, signal));

    return 'late' as const;
  };

  const late = waitUntilLate();

  try {
    const read = await Promise.all(
      run.runtime.context.map((readContext) =>
        readSource(run, readContext, { query, signal, late }),
      ),
    );

    return read.flat();
  } finally {
    over.abort();
  }
}

interface SourceRead {
  readonly query: ContextQuery;
  readonly signal: AbortSignal;
  readonly late: Promise<'late'>;
}

async function readSource(
  run: StepRun,
  readContext: ContextSource,
  asked: SourceRead,
): Promise<readonly ContextBlock[]> {
  const read = async () => {
    const blocks = await readContext(asked.query, asked.signal);

    // A copy, so what is checked here is what the record keeps, whatever the source does with its own.
    return structuredClone(blocks);
  };

  const settled = await Promise.race([toSettledResult(read()), asked.late]);

  if (settled === 'late') {
    logLeftOut(run, 'late');

    return [];
  }

  if (settled.status === 'rejected') {
    if (settled.reason instanceof StepOverError) {
      throw settled.reason;
    }

    logLeftOut(run, 'failed');

    return [];
  }

  const blocks = settled.value;

  if (pickShownItemIssue(blocks.flatMap((block) => block.shownItems ?? [])) !== null) {
    logLeftOut(run, 'bad-shown-item');

    return [];
  }

  return blocks;
}

// The error's own text may quote what the source read, so the log leaves it out.
function logLeftOut(run: StepRun, reason: 'late' | 'failed' | 'bad-shown-item'): void {
  run.ctx.log('agent.context_left_out', { threadID: run.thread.threadID, reason }, 'warn');
}

async function readNothingOnAbort(signal: AbortSignal): Promise<null> {
  await waitForAbort(signal);

  return null;
}
