import { describeError } from '../describe-error.ts';
import type { Settlement } from '../types.ts';
import type { PreparableHold } from './read-preparable-hold.ts';
import { STOPPED, runPrepare } from './run-prepare.ts';

interface SettlementSteps {
  // the hold whose approval must prepare first, or null to settle at once
  readonly readHold: () => PreparableHold | null;
  readonly settle: (prepared: unknown) => Settlement;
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
  const prepared = await runPrepare(hold.owned.operation.prepare, hold.input, steps.signal);

  if (prepared === STOPPED) {
    return { kind: 'stopped' };
  }

  return prepared.kind === 'failed' ? prepared : steps.settle(prepared.value);
}
