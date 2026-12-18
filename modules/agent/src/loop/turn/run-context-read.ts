import type { ReadTx } from '@heynixie/kernel';
import type { ContextBlock, ContextQuery, ContextSource } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { collectGivenSources } from './collect-given-sources.ts';
import { pickMarkIssue } from './pick-mark-issue.ts';
import type { Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Asks each context reader once per turn. A reader that fails leaves a block that says so, so the
// model never takes a missing memory for an empty one.
export async function runContextRead(run: StepRun, turnID: string): Promise<Moved> {
  const text = await run.ctx.read((tx) => readTurnText(tx, run.records, turnID));

  const opening = run.records.findLast(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const query: ContextQuery = {
    threadID: run.thread.threadID,
    text,
    epoch: opening === undefined ? 'start' : opening.eventID,
    opened: pickOpened(run.records, opening ?? null),
    contextWindow: run.runtime.settings.contextWindow,
    ...collectGivenSources(run.records),
    act: run.runtime.contextActFor(run.thread),
  };

  const blocks: ContextBlock[] = [];

  for (const readContext of run.runtime.context) {
    blocks.push(...(await readBlocks(readContext, query, run.ctx.signal)));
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

async function readTurnText(
  tx: ReadTx<LoopScope>,
  records: readonly LoopRecord[],
  turnID: string,
): Promise<string> {
  const inputs = records.filter(
    (record) => record.kind === 'input' && record.turnID === turnID && !record.erased,
  );

  const opened = await tx.readPayloads(inputs.map((record) => record.eventID));

  const texts = inputs.map((record) => {
    const payload = opened.get(record.eventID);
    const text = payload?.kind === 'present' ? payload.payload['text'] : undefined;

    return typeof text === 'string' ? text : '';
  });

  return texts.join('\n\n');
}

// A transcript is new until a context read follows its opening.
function pickOpened(
  records: readonly LoopRecord[],
  opening: LoopRecord | null,
): ContextQuery['opened'] {
  const since = opening === null ? records : records.slice(records.indexOf(opening) + 1);

  if (since.some((record) => record.kind === 'context')) {
    return null;
  }

  if (opening === null) {
    return 'first';
  }

  return opening.kind === 'renewed' ? 'renewal' : 'compaction';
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
