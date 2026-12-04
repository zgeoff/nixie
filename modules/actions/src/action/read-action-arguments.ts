import type { JSONObject, Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import type { ActionsTables } from '../types';
import { isJSONObject } from './is-json-object';

export interface ActionArguments {
  readonly tool: string;

  // null once a forget has shredded them
  readonly arguments: JSONObject | null;
}

// The tool and the arguments that a queued action stores, or null for an action that no row holds
export async function readActionArguments(
  log: Log,
  db: Kysely<unknown>,
  actionID: string,
): Promise<ActionArguments | null> {
  const row = await db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select(['tool', 'queued_sequence'])
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const [entry] = await readRecords(
    { ...log, writer: { ...log.writer, db } },
    { afterSequence: row.queued_sequence - 1, limit: 1 },
  );

  const erasable = entry?.record.erasable;
  const args = erasable?.status === 'readable' ? erasable.fields['arguments'] : undefined;

  return { tool: row.tool, arguments: isJSONObject(args) ? args : null };
}
