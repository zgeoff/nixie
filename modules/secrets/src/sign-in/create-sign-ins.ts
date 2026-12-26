import type { FeatureKit, WorkerContext } from '@heynixie/kernel';
import { createCodeTrades } from './create-code-trades.ts';
import { createPendingSignIns } from './create-pending-sign-ins.ts';
import { pickReturnRefusal } from './pick-return-refusal.ts';
import { runBegin } from './run-begin.ts';
import type { ServiceScope, SignInsPlan } from './sign-ins-plan.ts';
import type { BeginSignIn, BeginTx, BegunSignIn, FinishSignIn } from './types.ts';

const SWEEP_EVERY_MS = 60 * 60_000;

export interface SignIns {
  readonly begin: (holder: string, tx: BeginTx, asked: BeginSignIn) => Promise<BegunSignIn>;
  readonly finish: FinishSignIn;
  readonly worker: ReturnType<FeatureKit<ServiceScope>['worker']>;
}

// Sign-ins that go through your browser: each starts in an action, waits sealed for its return, and
// trades the return's code for a token once, for the session that started it.
export function createSignIns(plan: SignInsPlan): SignIns {
  const store = createPendingSignIns(plan);
  const trades = createCodeTrades(plan, store);

  // Those whose code this process is trading, which no sweep may end.
  const trading = new Set<string>();

  return {
    begin: (holder, tx, asked) => runBegin({ ...plan, store }, holder, tx, asked),
    finish: async (asked) => {
      const context = plan.getContext();

      const read = await context.read((tx) => store.readReturn(tx.wired, asked));

      if (read.kind === 'refused') {
        return read;
      }

      const found = read.found;

      const refusal =
        pickReturnRefusal({
          asked,
          provider: found.pending.provider,
          expiresAtMs: found.expiresAtMs,
          nowMs: context.clock.now(),
        }) ?? (found.isReplacedGone ? 'removal-under-way' : null);

      if (trading.has(found.signIn)) {
        return { kind: 'refused', reason: 'not-found' };
      }

      if (refusal !== null || asked.code === null) {
        return trades.refuse(found, refusal ?? 'provider-refused');
      }

      trading.add(found.signIn);

      try {
        return await trades.trade(found, asked.sessionID, asked.code);
      } finally {
        trading.delete(found.signIn);
      }
    },

    // Ends each sign-in whose code went out before nixie stopped, since a code is never sent twice,
    // and drops those that ran out long ago.
    worker: plan.kit.worker({
      name: 'end-sign-ins',
      everyMs: SWEEP_EVERY_MS,
      runsWhileHeld: true,
      work: async (context: WorkerContext<ServiceScope>) => {
        const overdue = await context.read((tx) => store.listOverdue(tx.wired));

        for (const row of overdue.filter((each) => !trading.has(each.sign_in_id))) {
          const signIn = row.sign_in_id;

          await (row.may_have_left === 1
            ? trades.endFailed(signIn, row.holder, 'provider-unreachable')
            : context.write((tx) => store.writeEnded(tx.wired, signIn, 'expired')));
        }
      },
    }),
  };
}
