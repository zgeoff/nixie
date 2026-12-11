import type { InputMessage } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import type { OpeningRecord } from '../session/read-session-opening';
import type { SessionStart } from '../types';
import { readLoopTurnInput } from './read-loop-turn-input';
import type { LoopStep } from './types';

export interface OpeningMessages {
  // one user message with a text block for each block of the opening, or none for an empty one
  readonly messages: readonly InputMessage[];
  readonly record: OpeningRecord;
}

// An opening holds no text of an inbox record the step has, so it renders as of that inbox. A
// compaction passes its summary, which the opening holds with no recent turns.
export async function readOpeningMessages(
  loop: LoopStep,
  start: SessionStart,
  summary?: string,
): Promise<OpeningMessages> {
  const rendered = await readLoopTurnInput(loop.step, loop.step.input.inbox, {
    start,
    isOpening: true,
    ...(summary === undefined ? {} : { summary }),
  });

  const opening = rendered.opening;

  invariant(opening !== null, 'an opening read no opening');

  return {
    messages:
      opening.blocks.length === 0
        ? []
        : [{ role: 'user', content: opening.blocks.map((text) => ({ type: 'text', text })) }],
    record: opening.record,
  };
}
