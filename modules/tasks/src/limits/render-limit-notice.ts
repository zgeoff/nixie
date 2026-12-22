import { match } from 'ts-pattern';
import type { LimitMeter } from '../types.ts';

export interface ReachedLimit {
  readonly meter: LimitMeter;
  readonly usedTurns: number;
  readonly limitTurns: number | null;

  // Why the run's turn failed as well, or null when it did not.
  readonly failure: string | null;
}

export function renderLimitNotice(name: string, reached: ReachedLimit): string {
  const notice = `The task "${name}" paused: ${renderLimitReason(reached)}. ${renderWayOn(reached.meter)}`;

  return reached.failure === null ? notice : `${notice}\n\n${reached.failure}`;
}

// Names the meter and gives no dollar figure, as v1's runs listing did, so a figure the provider
// priced never reads as a bill.
function renderLimitReason(reached: ReachedLimit): string {
  return match(reached.meter)
    .with('dollars', () => 'the run reached its dollar limit')
    .with(
      'unpriced',
      () =>
        "it has a dollar limit, and its model has no price for its last request, so nixie can't count what it spends",
    )
    .with(
      'turns',
      () =>
        `the run used ${String(reached.usedTurns)} turns of its limit of ${String(reached.limitTurns)}`,
    )
    .exhaustive();
}

function renderWayOn(meter: LimitMeter): string {
  return match(meter)
    .with(
      'unpriced',
      () =>
        'It keeps its work. Once the model has a price in the model settings, the owner can raise its limits to let it go on. Without one, each raise lets it send only one more request. Or stop the task and create it again with no dollar limit.',
    )
    .with(
      'turns',
      'dollars',
      () => 'It keeps its work, and goes on only when the owner raises its limits.',
    )
    .exhaustive();
}
