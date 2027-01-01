import { probeEvents } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { isOneOf } from '@zgeoff/std';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { DAMAGED_DETAIL } from './constants.ts';
import { parseRecordedActors } from './parse-recorded-actors.ts';
import type { InstallationFacts, InstallationRefusal, StoredActor } from './types.ts';

export interface StoredInstallation {
  readonly kind: 'read';
  readonly facts: InstallationFacts;
  readonly stored: readonly StoredActor[];
}

export async function readInstallationFacts(
  tx: ReadTransaction,
  keyBound: boolean,
): Promise<StoredInstallation | InstallationRefusal> {
  const db = KERNEL_OWNER.toTables(tx);

  const row = await db
    .selectFrom('kernel_installation')
    .select(['installation_id', 'state', 'actors'])
    .executeTakeFirst();

  if (row !== undefined && !isOneOf(row.state, ['staged', 'active'])) {
    return {
      kind: 'refused',
      reason: 'installation',
      detail: 'the store holds an unknown installation state; restore the store from a backup',
    };
  }

  const actors = await db
    .selectFrom('kernel_actors')
    .select(['role', 'actor_id', 'label'])
    .orderBy('role')
    .execute();

  const hasEvents = await probeEvents(tx);

  const recorded = row === undefined ? [] : parseRecordedActors(row.actors);

  if (recorded === null) {
    return { kind: 'refused', reason: 'installation', detail: DAMAGED_DETAIL };
  }

  return {
    kind: 'read',
    facts: {
      row:
        row === undefined
          ? null
          : { installationID: row.installation_id, state: row.state, actors: recorded },
      actorCount: actors.length,
      hasEvents,
      keyBound,
    },
    stored: actors.map((actor) => ({ role: actor.role, id: actor.actor_id, label: actor.label })),
  };
}
