// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { Actor, Hold, Verdict } from '@heynixie/core';
import { match } from 'ts-pattern';
import { apiImplementer } from '../api-implementer.ts';
import type { LiveHub } from '../live/create-live-hub.ts';
import { requireOwner } from '../require-owner.ts';
import { TASKS_LISTED_SCHEMA } from '../tasks/tasks-listed-schema.ts';
import type { APIPorts, PresentedHold } from '../types.ts';
import { digestCard } from './digest-card.ts';
import type { DrawnCard } from './digest-card.ts';

interface Answered {
  readonly state: 'done' | 'rejected' | 'failed' | 'invalid';
  readonly reason?: string;
}

export function createApprovalProcedures(ports: APIPorts, hub: LiveHub) {
  return {
    // A held call shows its operation, its reason, who asked, and its feature's card. Its raw input
    // stays out, since it can quote private words. A card that fails to build is left off.
    list: apiImplementer.approvals.list.handler(async (options) => {
      const context = options.context;
      const errors = options.errors;
      const owner = requireOwner(context, errors);
      const holds = ports.holds();

      const [drawn, taskNames] = await Promise.all([
        Promise.all(holds.map((hold) => drawCard(ports, hold))),
        readTaskNames(ports, owner, holds),
      ]);

      if (drawn.some((card) => card.isStopping)) {
        throw errors.STOPPED();
      }

      return {
        holds: holds.map((hold, index) => ({
          holdID: hold.holdID,
          operation: hold.operation,
          reason: hold.reason,
          atMs: hold.atMs,
          actor: pickRole(hold.actor.role),
          card: drawn[index]?.shown ?? null,
          cardHash: drawn[index]?.cardHash ?? '',
          context: {
            taskID: hold.context.taskID ?? null,
            taskName: taskNames.get(hold.context.taskID ?? '') ?? null,
            jobID: hold.context.jobID ?? null,
          },
        })),
      };
    }),

    // Core settles a hold once. A repeat of the same verdict answers how the first one ended. An
    // approval holds only while the card nixie would draw now is the one the owner saw.
    answer: apiImplementer.approvals.answer.handler(async (options) => {
      const input = options.input;
      const context = options.context;
      const errors = options.errors;
      const owner = requireOwner(context, errors);
      const hold = ports.holds().find((open) => open.holdID === input.holdID);

      if (input.verdict === 'approve' && hold !== undefined) {
        const drawn = await drawCard(ports, hold);

        // A card drawn while nixie stops differs from the one shown, and says nothing about it.
        if (drawn.isStopping) {
          throw errors.STOPPED();
        }

        if (drawn.cardHash !== input.cardHash) {
          throw errors.CARD_STALE();
        }
      }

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

interface DrawnHold extends DrawnCard {
  readonly isStopping: boolean;
}

// A card that fails to build is left off, and never replaced by the raw input.
async function drawCard(ports: APIPorts, hold: Hold): Promise<DrawnHold> {
  const presented = await ports
    .presentHold(hold)
    .catch((): PresentedHold => ({ kind: 'card', card: null }));

  return presented.kind === 'stopped'
    ? { ...digestCard(hold.holdID, null), isStopping: true }
    : { ...digestCard(hold.holdID, presented.card), isStopping: false };
}

// The name of each task that made a held call, as the owner's task list shows it, so a card names
// the task the owner knows. A task list the owner can't read leaves every name off.
async function readTaskNames(
  ports: APIPorts,
  owner: Actor,
  holds: readonly Hold[],
): Promise<ReadonlyMap<string, string>> {
  if (holds.every((hold) => hold.context.taskID === undefined)) {
    return new Map();
  }

  const listed = await ports.callAs(owner)('tasks.list', { include: 'all' });

  const parsed = listed.kind === 'done' ? TASKS_LISTED_SCHEMA.safeParse(listed.value) : null;

  return new Map(
    (parsed?.data ?? []).flatMap((task) => (task.name === null ? [] : [[task.taskID, task.name]])),
  );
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
