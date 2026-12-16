// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { Verdict } from '@heynixie/core';
import { match } from 'ts-pattern';
import { apiImplementer } from '../api-implementer.ts';
import type { LiveHub } from '../live/create-live-hub.ts';
import { requireOwner } from '../require-owner.ts';
import type { APIPorts } from '../types.ts';

interface Answered {
  readonly state: 'done' | 'rejected' | 'failed' | 'invalid';
  readonly reason?: string;
}

export function createApprovalProcedures(ports: APIPorts, hub: LiveHub) {
  return {
    // A held call shows its operation, its reason and who asked. Its input stays out, since it can
    // quote private words.
    list: apiImplementer.approvals.list.handler((options) => {
      const context = options.context;
      const errors = options.errors;

      requireOwner(context, errors.UNAUTHORIZED);

      return {
        holds: ports.holds().map((hold) => ({
          holdID: hold.holdID,
          operation: hold.operation,
          reason: hold.reason,
          atMs: hold.atMs,
          actor: pickRole(hold.actor.role),
        })),
      };
    }),

    // Core settles a hold once. A repeat of the same verdict answers how the first one ended.
    answer: apiImplementer.approvals.answer.handler(async (options) => {
      const input = options.input;
      const context = options.context;
      const errors = options.errors;
      const owner = requireOwner(context, errors.UNAUTHORIZED);

      const settled = await ports.settle(owner, input.holdID, input.verdict);

      hub.send({ kind: 'changed', topics: ['approvals', 'activity'] });

      return match(settled)
        .returnType<Answered>()
        .with({ kind: 'done' }, () => ({ state: 'done' }))
        .with({ kind: 'rejected' }, () => ({ state: 'rejected' }))
        .with({ kind: 'denied' }, (denied) => ({
          state: 'failed',
          reason: `the owner's rules now refuse it: ${denied.reason}`,
        }))
        .with({ kind: 'failed' }, (failed) => ({ state: 'failed', reason: failed.reason }))
        .with({ kind: 'invalid' }, (invalid) => ({ state: 'invalid', reason: invalid.issue }))
        .with({ kind: 'already-settled' }, (already) => {
          if (already.verdict !== input.verdict) {
            throw errors.CLOSED({ data: { verdict: already.verdict } });
          }

          return readFirstOutcome(ports, input.holdID, already.verdict);
        })
        .with({ kind: 'not-found' }, () => {
          throw errors.NOT_FOUND();
        })
        .with({ kind: 'stopped' }, () => {
          throw errors.STOPPED();
        })
        .with({ kind: 'not-owner' }, () => {
          throw new Error('the API settled as an actor that is not the owner');
        })
        .exhaustive();
    }),
  };
}

function pickRole(role: string) {
  if (role === 'owner' || role === 'assistant') {
    return role;
  }

  return role.startsWith('system') ? ('system' as const) : ('unknown' as const);
}

// The settled event keeps the outcome in the clear; the run's error went only to the first answer.
function readFirstOutcome(ports: APIPorts, holdID: string, verdict: Verdict): Answered {
  const settled = ports
    .history({ subject: { type: 'hold', id: holdID }, limit: 100 })
    .find((event) => event.kind === 'core.settled');

  const outcome = settled?.open?.['outcome'];
  const states: readonly Answered['state'][] = ['done', 'rejected', 'failed', 'invalid'];

  // The contract has no state for a call the rules refused on approval, so it answers failed.
  const state = outcome === 'denied' ? 'failed' : states.find((known) => known === outcome);

  return { state: state ?? (verdict === 'approve' ? 'done' : 'rejected') };
}
