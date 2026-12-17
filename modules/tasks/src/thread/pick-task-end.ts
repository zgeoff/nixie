import type { TurnOutcome } from '@heynixie/agent';
import { match } from 'ts-pattern';
import type { RunEndState } from '../types.ts';

export interface TaskEnd {
  readonly state: Exclude<RunEndState, 'stopped'>;

  // What the main thread hears, or null for a silent end.
  readonly notice: string | null;
}

// A task's run ends with its turn, once no message waits to wake it. A finished turn with a final reply reports it; one with none
// ends in silence, since the task chose to say nothing. Every other end tells the main thread, so a
// task never fails unseen.
export function pickTaskEnd(outcome: TurnOutcome, name: string, reply: string | null): TaskEnd {
  return match(outcome)
    .returnType<TaskEnd>()
    .with('finished', () => ({
      state: 'done',
      notice: reply === null ? null : `Report from the task "${name}":\n\n${reply}`,
    }))
    .with('failed', () => ({
      state: 'failed',
      notice: `The task "${name}" failed and did no more work.${reply === null ? '' : `\n\n${reply}`}`,
    }))
    .with('limit', () => ({
      state: 'failed',
      notice: `The task "${name}" stopped: it made as many model requests as one turn may, without finishing. Start it again with a narrower brief.`,
    }))
    .with('interrupted', () => ({
      state: 'interrupted',
      notice: `The task "${name}" was interrupted before it finished, and did no more work.`,
    }))
    .exhaustive();
}
