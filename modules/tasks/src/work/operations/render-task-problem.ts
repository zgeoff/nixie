import { match } from 'ts-pattern';
import type { RunMeter, TaskWaitBreak } from '../../types.ts';
import { renderGoneAction } from '../choice/render-gone-action.ts';
import { renderWaitBreak } from '../triggers/render-wait-break.ts';
import type { TaskAction } from '../types.ts';

export interface TaskProblemFacts {
  // The limit a run of the task is held at, or null.
  readonly meter: RunMeter | null;

  // Its run was interrupted, and waits for a message.
  readonly isInterrupted: boolean;
  readonly waitBreak: TaskWaitBreak | null;

  // What it was given that has gone.
  readonly gone: readonly TaskAction[];
}

// What keeps a task from working and what to do about it, or null.
export function renderTaskProblem(facts: TaskProblemFacts): string | null {
  const problems = [
    ...(facts.meter === null ? [] : [renderMeter(facts.meter)]),
    ...(facts.isInterrupted ? ['It was interrupted. Send it a message to let it go on.'] : []),
    ...(facts.waitBreak === null ? [] : [renderNoStart(facts.waitBreak)]),
    ...facts.gone.map((action) => `${renderGoneAction(action)}.`),
  ];

  return problems.length === 0 ? null : problems.join(' ');
}

const AT_MAXIMUM =
  'If the limit is at the maximum for all tasks, the owner must raise the maximum first.';

function renderMeter(meter: RunMeter): string {
  return match(meter)
    .with(
      'turns',
      () =>
        `It used all the turns of its limit. It goes on only when the owner raises the limit. ${AT_MAXIMUM}`,
    )
    .with(
      'dollars',
      () =>
        `It reached its dollar limit. It goes on only when the owner raises the limit. ${AT_MAXIMUM}`,
    )
    .with(
      'unpriced',
      () =>
        `It has a dollar limit, and nixie couldn't count what its last request cost: its model has no price, or it ended without saying what it used. It goes on once the owner raises the limit. If the model has no price, the owner must first choose one with a known price. ${AT_MAXIMUM}`,
    )
    .with(
      'no-price',
      () =>
        "It has a dollar limit, and nixie doesn't know what its model costs. It goes on once the owner chooses a model with a known price.",
    )
    .exhaustive();
}

function renderNoStart(waitBreak: TaskWaitBreak): string {
  return waitBreak === 'held'
    ? 'Its only start time went by while it was held. Send it a message or set a new time to start it.'
    : `The wait that starts it is in trouble: ${renderWaitBreak(waitBreak)}`;
}
