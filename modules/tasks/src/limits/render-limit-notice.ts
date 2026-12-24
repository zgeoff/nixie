import { match } from 'ts-pattern';
import type { LimitMeter } from '../types.ts';

export interface ReachedLimit {
  readonly meter: LimitMeter;
  readonly usedTurns: number;
  readonly limitTurns: number | null;

  // Why the run's turn failed as well, or null when it did not.
  readonly failure: string | null;

  // The user's configured name.
  readonly ownerName: string;
}

export function renderLimitNotice(name: string, reached: ReachedLimit): string {
  const notice = `The task "${name}" paused: ${renderLimitReason(reached)}. ${renderWayOn(reached.meter, reached.ownerName)} A limit at the maximum for all tasks needs that maximum raised first.`;

  return reached.failure === null ? notice : `${notice}\n\n${reached.failure}`;
}

// Names the meter and gives no dollar figure, so a figure the provider priced never reads as a
// bill.
function renderLimitReason(reached: ReachedLimit): string {
  return match(reached.meter)
    .with('dollars', () => 'the run reached its dollar limit')
    .with(
      'unpriced',
      () =>
        "it has a dollar limit, and nixie couldn't count what its last request cost: its model has no price, or it ended without saying what it used",
    )
    .with(
      'turns',
      () =>
        `the run used ${String(reached.usedTurns)} turns of its limit of ${String(reached.limitTurns)}`,
    )
    .exhaustive();
}

function renderWayOn(meter: LimitMeter, ownerName: string): string {
  return match(meter)
    .with(
      'unpriced',
      () =>
        `It keeps its work, and goes on once ${ownerName} raises its limits. If the model has no price, ${ownerName} must also choose one with a known price.`,
    )
    .with(
      'turns',
      'dollars',
      () => `It keeps its work, and goes on only when ${ownerName} raises its limits.`,
    )
    .exhaustive();
}
