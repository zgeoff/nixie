import type { WriteTransaction } from '@heynixie/storage';
import { z } from 'zod';
import type { EventLog } from '../core-tier/types.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import type {
  InstallationFacts,
  InstallationRefusal,
  RecordedActor,
  StoredActor,
} from './types.ts';

export interface StoredInstallation {
  readonly kind: 'read';
  readonly facts: InstallationFacts;
  readonly stored: readonly StoredActor[];
}

export const DAMAGED_DETAIL =
  "the installation's record of its actors is damaged; restore the store from a backup";

export async function readInstallationFacts(
  tx: WriteTransaction,
  log: EventLog,
  keyBound: boolean,
): Promise<StoredInstallation | InstallationRefusal> {
  const db = KERNEL_OWNER.toTables(tx);

  const row = await db
    .selectFrom('kernel_installation')
    .select(['installation_id', 'state', 'actors'])
    .executeTakeFirst();

  const actors = await db
    .selectFrom('kernel_actors')
    .select(['role', 'actor_id', 'label'])
    .orderBy('role')
    .execute();

  const events = await log.read(tx, { limit: 1 });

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
      hasEvents: events.length > 0,
      keyBound,
    },
    stored: actors.map((actor) => ({ role: actor.role, id: actor.actor_id, label: actor.label })),
  };
}

const RecordedActorsSchema = z.array(z.object({ role: z.string(), id: z.string() }));

export function parseRecordedActors(text: string): readonly RecordedActor[] | null {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }

  const parsed = RecordedActorsSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}
