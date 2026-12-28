import { toTagged } from '@zgeoff/std';
import { z } from 'zod';
import { ACTION_SETTLED } from '../../act/constants.ts';
import { parseActionClear } from '../../act/parse-action-clear.ts';
import type { ActionClears } from '../../act/parse-action-clear.ts';
import type { EventEnvelope } from '../../core-tier/types.ts';
import type { KernelContext, KernelReadTx } from '../../kernel-parts.ts';
import type { ActionID, ActionOrigin, CanReadAction, WiredRead } from '../../types.ts';

// What one read asks canReadAction with.
export interface ActionGate {
  readonly canRead: CanReadAction;
  readonly wired: WiredRead;
  readonly caller: Parameters<CanReadAction>[1];
}

// The columns of an action that a check reads.
export interface CheckedAction {
  readonly action_id: string;
  readonly actor_id: string;
  readonly cause: string;
  readonly settled_event_id: string | null;
}

export const SUBJECTS = z.array(z.object({ type: z.string(), id: z.string() }));

// Loads what a batch of actions refers to, and returns whether the caller may see each one. With no
// gate it loads nothing and the caller sees all.
export async function readActionCheck(
  context: Pick<KernelContext, 'log'>,
  ktx: KernelReadTx,
  gate: ActionGate | null,
  rows: readonly CheckedAction[],
): Promise<(row: CheckedAction) => Promise<boolean>> {
  if (gate === null) {
    return () => Promise.resolve(true);
  }

  const actionIDs = rows.map((row) => row.action_id);
  const settledIDs = rows.map((row) => row.settled_event_id).filter((id) => id !== null);

  const readRows = await readReadRows(ktx, actionIDs);

  const reads = Map.groupBy(readRows, (row) => row.action_id);

  const settled = await context.log.readEnvelopes(ktx.tx, settledIDs);

  return (row) => {
    const envelope = row.settled_event_id === null ? undefined : settled.get(row.settled_event_id);

    return gate.canRead(gate.wired, gate.caller, {
      actionID: toTagged<ActionID>(row.action_id),
      actorID: row.actor_id,
      cause: SUBJECTS.parse(JSON.parse(row.cause)),
      reads: (reads.get(row.action_id) ?? []).map((read) => ({
        type: read.subject_type,
        id: read.subject_id,
      })),
      sources: parseSettledClear(envelope).sources ?? [],
    });
  };
}

// The gate for one read, or null for a caller who sees every action: the user, and each caller of a
// host that gives no canReadAction.
export function pickActionGate(
  context: Pick<KernelContext, 'canReadAction' | 'yourActorID'>,
  wired: WiredRead,
  origin: Pick<ActionOrigin, 'actor' | 'cause'>,
): ActionGate | null {
  const canRead = context.canReadAction;

  if (canRead === null || origin.actor.id === context.yourActorID) {
    return null;
  }

  return { canRead, wired, caller: { actorID: origin.actor.id, cause: origin.cause } };
}

export function readReadRows(ktx: KernelReadTx, actionIDs: readonly string[]) {
  return ktx.db
    .selectFrom('kernel_action_reads')
    .select(['action_id', 'subject_type', 'subject_id'])
    .where('action_id', 'in', actionIDs)
    .orderBy('action_id')
    .orderBy('subject_type')
    .orderBy('subject_id')
    .execute();
}

export function parseSettledClear(
  envelope: EventEnvelope | undefined,
): Pick<ActionClears[typeof ACTION_SETTLED], 'sources' | 'earlierShortID'> {
  return envelope === undefined ? {} : parseActionClear(ACTION_SETTLED, envelope.clear);
}
