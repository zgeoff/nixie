import { match } from 'ts-pattern';
import type { LimitMeter, OwnerClauses, RunMeter } from '../types.ts';
import { buildOwnerClauses } from './build-owner-clauses.ts';

export interface ReachedLimit {
  // The task's name.
  readonly name: string;
  readonly meter: RunMeter;
  readonly usedTurns: number | string;
  readonly limitTurns: number | string | null;

  // Why the run's turn failed as well, or null when it did not.
  readonly failure: string | null;
}

// Why a run waits at its limit, and what lets it go on. ownerName is the user's configured name, for a
// model, or null for the user's own page.
export function renderLimitNotice(reached: ReachedLimit, ownerName: string | null): string {
  const owner = buildOwnerClauses(ownerName);
  const meter = reached.meter;

  // The run waits before its first request, so no turn of it has failed.
  if (meter === 'no-price') {
    return `The task "${reached.name}" is held: it has a dollar limit, and nixie doesn't know what its model costs. It goes on once ${owner.chooses} a model with a known price.`;
  }

  if (meter === 'limits-damaged') {
    return `The task "${reached.name}" is held: nixie can't read your limits for tasks. It goes on once ${owner.sets} them again.`;
  }

  const notice = `The task "${reached.name}" paused: ${renderLimitReason(meter, reached)}. ${renderWayOn(meter, owner)} A limit at the maximum for all tasks needs that maximum raised first.`;

  return reached.failure === null ? notice : `${notice}\n\n${reached.failure}`;
}

// Names the meter and gives no dollar figure, so a figure the provider priced never reads as a
// bill.
function renderLimitReason(meter: LimitMeter, reached: ReachedLimit): string {
  return match(meter)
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

function renderWayOn(meter: LimitMeter, owner: OwnerClauses): string {
  return match(meter)
    .with(
      'unpriced',
      () =>
        `It keeps its work, and goes on once ${owner.raises} its limits. If the model has no price, ${owner.must} also choose one with a known price.`,
    )
    .with(
      'turns',
      'dollars',
      () => `It keeps its work, and goes on only when ${owner.raises} its limits.`,
    )
    .exhaustive();
}
