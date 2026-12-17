import type { Actor, Decision, PolicyCall, Settlement, Verdict } from '../types.ts';
import type { HeldCall } from './read-held-call.ts';
import { STOPPED } from './run-prepare.ts';

interface OrderedSettleSteps {
  // The held call an owner's approval asks the policy about again, or null for any other verdict.
  readonly readRecheck: (settler: Actor, holdID: string, verdict: Verdict) => HeldCall | null;
  readonly askPolicy: (call: PolicyCall<unknown>) => Promise<Decision | typeof STOPPED>;
  readonly nowMs: () => number;
  readonly refuse: (settler: Actor, holdID: string, verdict: Verdict, reason: string) => Settlement;
  readonly settle: (settler: Actor, holdID: string, verdict: Verdict) => Promise<Settlement>;
}

type Settle = (settler: Actor, holdID: string, verdict: Verdict) => Promise<Settlement>;

interface StartedSettlement {
  readonly settled: Promise<Settlement>;
}

// An approval asks the policy again, with the rules now in force and the call's recorded context,
// and a deny settles the hold unrun. Each settlement waits its turn through that check, so they
// still settle in call order; a prepare runs after the turn.
export function createOrderedSettle(steps: OrderedSettleSteps): Settle {
  let turn: Promise<void> = Promise.resolve();

  return async (settler, holdID, verdict) => {
    const previous = turn;
    const done = Promise.withResolvers<void>();

    turn = done.promise;

    let started: StartedSettlement;

    try {
      await previous;

      started = await startSettlement(steps, settler, holdID, verdict);
    } finally {
      done.resolve();
    }

    return started.settled;
  };
}

async function startSettlement(
  steps: OrderedSettleSteps,
  settler: Actor,
  holdID: string,
  verdict: Verdict,
): Promise<StartedSettlement> {
  const held = readSafely(steps, settler, holdID, verdict);

  const decision =
    held === null
      ? null
      : await steps.askPolicy(
          Object.freeze({
            actor: held.actor,
            operation: held.operation,
            input: held.input,
            nowMs: steps.nowMs(),
            context: held.context,
          }),
        );

  if (decision === STOPPED) {
    return { settled: Promise.resolve({ kind: 'stopped' }) };
  }

  if (decision?.kind === 'deny') {
    return { settled: Promise.resolve(steps.refuse(settler, holdID, verdict, decision.reason)) };
  }

  return { settled: steps.settle(settler, holdID, verdict) };
}

// A hold the store can't read now isn't asked about; the settlement's own transaction answers it.
function readSafely(
  steps: OrderedSettleSteps,
  settler: Actor,
  holdID: string,
  verdict: Verdict,
): HeldCall | null {
  try {
    return steps.readRecheck(settler, holdID, verdict);
  } catch {
    return null;
  }
}
