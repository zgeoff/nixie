import type { TaskWaitBreak } from '../../types.ts';
import { renderGoneAction } from '../choice/render-gone-action.ts';
import { renderWaitBreak } from '../triggers/render-wait-break.ts';
import type { TaskAction } from '../types.ts';

export interface TaskProblemFacts {
  readonly missingModel: string | null;

  // Its run was interrupted, and waits for a message.
  readonly isInterrupted: boolean;

  // An answer it asked for came past the limit on wakes, and didn't wake it.
  readonly isUnheard: boolean;
  readonly waitBreak: TaskWaitBreak | null;

  // What it was given that has gone.
  readonly gone: readonly TaskAction[];
}

// What keeps a task from working and what to do about it, or null.
export function renderTaskProblem(facts: TaskProblemFacts): string | null {
  const problems = [
    ...(facts.missingModel === null
      ? []
      : [
          `The model "${facts.missingModel}" is gone. Bring it back or choose another model for this task.`,
        ]),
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

function renderNoStart(waitBreak: TaskWaitBreak): string {
  return waitBreak === 'held'
    ? 'Its only start time went by while it was held. Send it a message or set a new time to start it.'
    : `The trigger that starts it is in trouble: ${renderWaitBreak(waitBreak)}`;
}
