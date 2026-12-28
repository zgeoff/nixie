import { z } from 'zod';
import { readStoppedCause } from '../act/read-stopped-cause.ts';
import type { KernelContext, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import { isOwnerRetry } from '../sends/decide/is-owner-retry.ts';
import { parseSendUses } from '../sends/parse-send-uses.ts';
import type { SendRow } from '../sends/types.ts';
import type { Hold } from '../types.ts';
import { collectHolds } from './collect-holds.ts';
import type { HoldFacts } from './collect-holds.ts';
import { EVERYTHING, PAUSED_REASON } from './constants.ts';
import { readActorHold } from './read-actor-hold.ts';
import type { ActorWork } from './types.ts';

const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

type SendContext = Pick<
  KernelContext,
  'findLifetime' | 'isActorBound' | 'isActorRetired' | 'readIsWorkResolved'
>;

interface CheckedSend {
  readonly row: SendRow;

  // Whether the operation's send runs while nixie is paused.
  readonly runsWhileHeld: boolean;

  // Whether the holds are asked for an answer that would make another attempt.
  readonly isSendAgain?: boolean;
}

// A send that has started runs to its outcome whatever becomes of the work that asked for it, so
// only a hold on everything, on something it uses or on an actor or caller nixie can't resolve
// keeps its next attempt waiting. One that runs while nixie is paused gets past that pause alone.
export async function readSendHolds(
  ktx: KernelReadTx | KernelWriteTx,
  context: SendContext,
  facts: HoldFacts,
  send: CheckedSend,
): Promise<readonly Hold[]> {
  const action = await ktx.db
    .selectFrom('kernel_actions')
    .select(['actor_id', 'cause'])
    .where('action_id', '=', send.row.action_id)
    .executeTakeFirst();

  const cause = action === undefined ? [] : SUBJECTS.parse(JSON.parse(action.cause));

  const unbound =
    action === undefined
      ? null
      : await readSenderHold(ktx, context, send, { actorID: action.actor_id, cause });

  const holds = pickSendHolds(facts, send, cause);

  return unbound === null ? holds : [...holds, unbound];
}

// A probe, and your word that a send happened or to drop it, only settle what became of it, so they
// reach stopped work whose actor has a new lifetime since, as they reach a retired one's. Another
// attempt still waits, because the new lifetime gives the old work nothing.
async function readSenderHold(
  ktx: KernelReadTx | KernelWriteTx,
  context: SendContext,
  send: CheckedSend,
  work: ActorWork,
): Promise<Hold | null> {
  const isReplaced =
    !context.isActorBound(work.actorID, work.cause) && context.findLifetime(work.actorID) !== null;

  const isSettling = isLookedAt(send.row) && send.isSendAgain !== true;

  if (isReplaced && isSettling && (await readStoppedCause(ktx, work.cause)) !== null) {
    return null;
  }

  return readActorHold(ktx, context, work);
}

// Whether the next step asks what became of an attempt that went out, rather than making one.
function isLookedAt(row: SendRow): boolean {
  return row.state === 'unknown' || row.state === 'working';
}

function pickSendHolds(
  facts: HoldFacts,
  send: CheckedSend,
  cause: readonly Hold['subject'][],
): readonly Hold[] {
  const uses = parseSendUses(send.row);

  const holds = collectHolds(facts, [...cause, ...uses]).filter(
    (hold) =>
      !send.runsWhileHeld || hold.subject.type !== EVERYTHING.type || hold.reason !== PAUSED_REASON,
  );

  return isWaitingToStart(send.row)
    ? holds
    : holds.filter(
        (hold) =>
          uses.some((subject) => isSame(subject, hold.subject)) ||
          !cause.some((subject) => isSame(subject, hold.subject)),
      );
}

// Whether the next step is a first attempt. A restore counts a send that only waited as tried once,
// but an attempt leaves a key, or a refused key. The user's own "Send it again" starts it at once.
function isWaitingToStart(row: SendRow): boolean {
  const hasStarted = row.send_key !== null || row.refused_keys > 0;

  return !hasStarted && !isLookedAt(row) && !isOwnerRetry(row);
}

function isSame(left: Hold['subject'], right: Hold['subject']): boolean {
  return left.type === right.type && left.id === right.id;
}
