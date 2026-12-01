import type { TurnStop } from '@heynixie/sessions/runner';
import { checkSpendTurns } from '../gate/check-spend-turns';
import { holdTaskOnRefusal } from '../route/hold-task-on-refusal';
import { holdTaskOnRoute } from '../route/hold-task-on-route';
import type { SpendContext } from '../types';

// What the sessions module asks of the stop before each turn, over the stop that the spendStop
// section sets up.
export function buildTurnStop(spend: SpendContext): TurnStop {
  return {
    clock: spend.clock,
    planLogins: spend.planLogins,
    checkTurns: async () => {
      await checkSpendTurns(spend);
    },
    holdOnRoute: (taskID, profileID) => holdTaskOnRoute(spend, taskID, profileID),
    holdOnRefusal: (step) => holdTaskOnRefusal(spend, step),
  };
}
