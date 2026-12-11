import type { TurnFacts } from './pick-turn-end';
import type { LoopStep } from './types';

export function pickTurnFacts(loop: LoopStep): TurnFacts {
  return {
    modelCallLimit: loop.step.run.modelCallLimit ?? null,
    isInterrupted: loop.step.input.interrupt.aborted,
  };
}
