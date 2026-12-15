import type { RuleSource } from '@heynixie/policy/rules';
import type { InputMessage } from '@heynixie/wire/loop';
import type { OpeningRecord } from '../session/read-session-opening';
import { readSessionTurn } from '../session/read-session-turn';
import type { OpeningOptions } from '../turn/read-opening';
import { readOpening } from '../turn/read-opening';
import type { SessionStart } from '../types';
import type { LoopStep } from './types';

export interface OpeningMessages {
  readonly sources: readonly RuleSource[];

  // one user message with a text block for each block of the opening, or none for an empty one
  readonly messages: readonly InputMessage[];
  readonly record: OpeningRecord;
}

// An opening holds no text of an inbox record the step has, so it renders as of that inbox. A
// compaction passes its summary, which the opening holds before the newest recent turns.
export async function readOpeningMessages(
  loop: LoopStep,
  start: SessionStart,
  options: OpeningOptions = {},
): Promise<OpeningMessages> {
  const run = loop.step.run;

  const turn = await readSessionTurn(loop.step, start, true);

  const opening = await readOpening(
    turn,
    start,
    { defaultZone: run.defaultZone, now: new Date(run.context.clock.now()) },
    options,
  );

  return {
    messages:
      opening.blocks.length === 0
        ? []
        : [{ role: 'user', content: opening.blocks.map((text) => ({ type: 'text', text })) }],
    record: opening.record,
    sources: opening.sources,
  };
}
