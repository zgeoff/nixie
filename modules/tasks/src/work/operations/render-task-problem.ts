import { match } from 'ts-pattern';
import { buildOwnerClauses } from '../../limits/build-owner-clauses.ts';
import type { OwnerClauses, RunMeter, TaskWaitBreak } from '../../types.ts';
import { renderGoneAction } from '../choice/render-gone-action.ts';
import { renderWaitBreak } from '../triggers/render-wait-break.ts';
import type { TaskAction } from '../types.ts';

export interface TaskProblemFacts {
  // The limit a run of the task is held at, or null.
  readonly meter: RunMeter | null;

  // Its run was interrupted, and waits for a message.
  readonly isInterrupted: boolean;

  // An answer it asked for came past the limit on wakes, and didn't wake it.
  readonly isUnheard: boolean;
  readonly waitBreak: TaskWaitBreak | null;

  // What it was given that has gone.
  readonly gone: readonly TaskAction[];

  // The user's configured name, for a model, or null for the user's own page.
  readonly ownerName: string | null;
}

// What keeps a task from working and what to do about it, or null.
export function renderTaskProblem(facts: TaskProblemFacts): string | null {
  const problems = [
    ...(facts.meter === null ? [] : [renderMeter(facts.meter, buildOwnerClauses(facts.ownerName))]),
    ...(facts.isInterrupted ? ['It was interrupted. Send it a message to let it go on.'] : []),
    ...(facts.isUnheard
      ? [
          'What it asked for came, but too many messages in a row had woken it, so it has not read that. Send it a message to let it go on.',
        ]
      : []),
    ...(facts.waitBreak === null ? [] : [renderNoStart(facts.waitBreak)]),
    ...facts.gone.map((action) => `${renderGoneAction(action)}.`),
  ];

  return problems.length === 0 ? null : problems.join(' ');
}

function renderMeter(meter: RunMeter, owner: OwnerClauses): string {
  const atMaximum = `If the limit is at the maximum for all tasks, ${owner.must} raise the maximum first.`;

  return match(meter)
    .with(
      'turns',
      () =>
        `It used all the turns of its limit. It goes on only when ${owner.raises} the limit. ${atMaximum}`,
    )
    .with(
      'dollars',
      () =>
        `It reached its dollar limit. It goes on only when ${owner.raises} the limit. ${atMaximum}`,
    )
    .with(
      'unpriced',
      () =>
        `It has a dollar limit, and nixie couldn't count what its last request cost: its model has no price, or it ended without saying what it used. It goes on once ${owner.raises} the limit. If the model has no price, ${owner.must} also choose one with a known price. ${atMaximum}`,
    )
    .with(
      'no-price',
      () =>
        `It has a dollar limit, and nixie doesn't know what its model costs. It goes on once ${owner.chooses} a model with a known price.`,
    )
    .with(
      'limits-damaged',
      () => `nixie can't read the limits for tasks. It goes on once ${owner.sets} them again.`,
    )
    .exhaustive();
}

function renderNoStart(waitBreak: TaskWaitBreak): string {
  return waitBreak === 'held'
    ? 'Its only start time went by while it was held. Send it a message or set a new time to start it.'
    : `The trigger that starts it is in trouble: ${renderWaitBreak(waitBreak)}`;
}
