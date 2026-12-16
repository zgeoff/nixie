import { describeError } from '../describe-error.ts';
import type { Settlement } from '../types.ts';
import type { PreparableHold } from './read-preparable-hold.ts';
import type { PrepareAccess } from './run-prepare.ts';
import { STOPPED, runPrepare } from './run-prepare.ts';

interface SettlementSteps {
  // the hold whose approval must prepare first, or null to settle at once
  readonly readHold: () => PreparableHold | null;
  readonly settle: (prepared: unknown) => Settlement;

  // the reads and context the hold's prepare gets, as the actor that made the held call
  readonly accessFor: (hold: PreparableHold) => PrepareAccess;
  readonly signal: AbortSignal;
}

// Settles at once, in the order the calls came, unless the approval must prepare: then it awaits
// the prepare before the settle transaction. A failed prepare leaves the hold open for another try.
export function runSettlement(steps: SettlementSteps): Promise<Settlement> {
  let hold: PreparableHold | null;

  try {
    hold = steps.readHold();
  } catch (error) {
    return Promise.resolve({ kind: 'failed', reason: describeError(error) });
  }

  return hold === null ? Promise.resolve(steps.settle(undefined)) : runPrepared(steps, hold);
}

async function runPrepared(steps: SettlementSteps, hold: PreparableHold): Promise<Settlement> {
  const prepared = await runPrepare(
    hold.owned.operation.prepare,
    hold.input,
    steps.signal,
    steps.accessFor(hold),
  );

  if (prepared === STOPPED) {
    return { kind: 'stopped' };
  }

  return prepared.kind === 'failed' ? prepared : steps.settle(prepared.value);
}
