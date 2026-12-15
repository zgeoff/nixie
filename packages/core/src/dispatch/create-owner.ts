import type { Answer, Owner, Policy, Receipt } from '../types.ts';
import { invokeOperation } from './invoke-operation.ts';
import { runPolicy } from './run-policy.ts';
import { toMessage } from './to-message.ts';
import type { Ledger, Pending } from './types.ts';

interface OwnerOptions {
  policy: Policy;
  ledger: Ledger;
}

// Settles held steps: each runs at most once, under its own step ID, after the policy and the
// operation's stale check pass again on the frozen input.
export function createOwner(options: OwnerOptions): Owner {
  const ledger = options.ledger;

  const settle = (pending: Pending, outcome: Receipt['outcome'], reason: string, extra = {}) => {
    const receipt: Receipt = { ...pending.step, outcome, reason };

    ledger.settled.set(pending.step.id, receipt);
    ledger.record({ ...receipt, actor: pending.actor.id, ...extra });

    return receipt;
  };

  const decide = async (pending: Pending, answer: 'approve' | 'deny'): Promise<Receipt> => {
    if (answer === 'deny') {
      return settle(pending, 'denied', 'owner denied');
    }

    const verdict = runPolicy(options.policy, {
      actor: pending.actor,
      operation: pending.step.operation,
      input: pending.step.input,
    });

    if (!verdict.ok) {
      return settle(pending, 'failed', verdict.reason, { error: verdict.reason });
    }

    if (verdict.decision === 'deny') {
      return settle(pending, 'denied', `policy now denies: ${verdict.reason}`);
    }

    const ctx = {
      attempt: pending.step.id,
      runId: pending.step.runId,
      actor: pending.actor,
      signal: new AbortController().signal,
    };

    try {
      const stale = pending.registered.operation.stale?.(pending.step.input, ctx);

      if (stale !== undefined) {
        return settle(pending, 'failed', `stale: ${stale}`);
      }
    } catch (error) {
      const reason = `approval check failed: ${toMessage(error)}`;

      return settle(pending, 'failed', reason, { error: reason });
    }

    const input = structuredClone(pending.step.input);

    const outcome = await invokeOperation(pending.registered.operation, input, ctx);

    return outcome.ok
      ? settle(pending, 'done', 'owner approved', { result: outcome.value })
      : settle(pending, 'failed', outcome.reason, { error: outcome.reason });
  };

  return {
    async answer(stepID, answer): Promise<Answer> {
      const settling = ledger.settling.get(stepID);

      if (settling !== undefined) {
        return { kind: 'already-settled', receipt: await settling };
      }

      const pending = ledger.pending.get(stepID);

      if (pending === undefined) {
        const receipt = ledger.settled.get(stepID);

        return receipt === undefined ? { kind: 'unknown' } : { kind: 'already-settled', receipt };
      }

      // a second answer that arrives while this one runs waits for the same receipt
      const decision = decide(pending, answer);

      ledger.settling.set(stepID, decision);

      try {
        return { kind: 'settled', receipt: await decision };
      } finally {
        ledger.pending.delete(stepID);
        ledger.settling.delete(stepID);
      }
    },
    pending() {
      return [...ledger.pending.values()].map((item) => item.step);
    },
    activity(filter = {}) {
      return ledger.entries.filter(
        (entry) =>
          (filter.runId === undefined || entry.runId === filter.runId) &&
          (filter.actor === undefined || entry.actor === filter.actor),
      );
    },
  };
}
