import { z } from 'zod';
import type { KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import { isOwnerRetry } from '../sends/decide/is-owner-retry.ts';
import { parseSendUses } from '../sends/parse-send-uses.ts';
import type { SendRow } from '../sends/types.ts';
import type { Hold } from '../types.ts';
import { collectHolds } from './collect-holds.ts';
import type { HoldFacts } from './collect-holds.ts';
import { EVERYTHING, PAUSED_REASON } from './constants.ts';

const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

// A send that has started runs to its outcome whatever becomes of the work that asked for it, so
// only a hold on everything, or on something it uses, keeps its next attempt waiting. One that runs
// while nixie is paused gets past that pause alone.
export async function readSendHolds(
  ktx: KernelReadTx | KernelWriteTx,
  facts: HoldFacts,
  row: SendRow,
  runsWhileHeld: boolean,
): Promise<readonly Hold[]> {
  if (facts.holds.length === 0) {
    return [];
  }

  const action = await ktx.db
    .selectFrom('kernel_actions')
    .select('cause')
    .where('action_id', '=', row.action_id)
    .executeTakeFirst();

  const cause = action === undefined ? [] : SUBJECTS.parse(JSON.parse(action.cause));
  const uses = parseSendUses(row);

  const holds = collectHolds(facts, [...cause, ...uses]).filter(
    (hold) =>
      !runsWhileHeld || hold.subject.type !== EVERYTHING.type || hold.reason !== PAUSED_REASON,
  );

  return isWaitingToStart(row)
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
  const isLookedAt = row.state === 'unknown' || row.state === 'working';

  return !hasStarted && !isLookedAt && !isOwnerRetry(row);
}

function isSame(left: Hold['subject'], right: Hold['subject']): boolean {
  return left.type === right.type && left.id === right.id;
}
