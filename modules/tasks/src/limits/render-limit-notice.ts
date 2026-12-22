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
  return (
    `The task "${name}" paused: ${renderLimitReason(reached)}. It keeps its work, and goes on ` +
    `only when the owner raises its limits.${reached.failure === null ? '' : `\n\n${reached.failure}`}`
  );
}

// Names the meter and gives no dollar figure, as v1's runs listing did, so a figure the provider
// priced never reads as a bill.
function renderLimitReason(reached: ReachedLimit): string {
  return match(reached.meter)
    .with('dollars', () => 'the run reached its dollar limit')
    .with(
      'unpriced',
      () =>
        "a request couldn't be priced, because the model's prices changed while it ran or no stored prices cover the model",
    )
    .with(
      'turns',
      () =>
        `the run used ${String(reached.usedTurns)} turns of its limit of ${String(reached.limitTurns)}`,
    )
    .exhaustive();
}
