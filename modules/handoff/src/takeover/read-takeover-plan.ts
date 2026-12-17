import { readQueryRows } from '@heynixie/db/database';
import type { LogTables } from '@heynixie/log/records';
import { parseJSONObject } from '@heynixie/log/records';
import type { RemindersTables } from '@heynixie/reminders';
import {
  reminderCancelledCodec,
  reminderSetCodec,
  reminderUpdatedCodec,
} from '@heynixie/reminders';
import type { HoldSource } from '@heynixie/tasks/task';
import { conversationTaskID, readTaskGate } from '@heynixie/tasks/task';
import type { TriggersTables } from '@heynixie/triggers/source';
import { readArmedDefinitions, readSpentOneShots } from '@heynixie/triggers/source';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Refused } from '../types';
import type { LoggedReminder, TakeoverPick, TakeoverPickRefusal } from './pick-takeover';
import { pickTakeover } from './pick-takeover';

export type TakeoverPlan = TakeoverPick | TakeoverPickRefusal | Refused<'source-held'>;

// Reads a stopped v1 copy's pending one-time reminders with v1's own readers. A v1 hold refuses the
// takeover, so v2 never delivers early: nixie's pause through v1's gate, and each feature's hold,
// such as the spending stop, through the hold sources the caller passes as v1's server would.
export async function readTakeoverPlan(
  db: Kysely<unknown>,
  holdSources: readonly HoldSource[],
): Promise<TakeoverPlan> {
  const gate = await readTaskGate(db, conversationTaskID, 'conversation_trigger');

  const held = gate.open ? await readHeldReason(db, holdSources) : gate.reason;

  if (held !== null) {
    return {
      kind: 'refused',
      code: 'source-held',
      reason: `v1 holds its reminders back for ${held}; resume v1, stop it cleanly, then hand off again`,
    };
  }

  const armed = await readArmedDefinitions(db, 'schedule');
  const reminders = await readLoggedReminders(db);

  const hashes = [
    ...armed.map((row) => row.definitionHash),
    ...reminders.flatMap((reminder) => (reminder.hash === null ? [] : [reminder.hash])),
  ];

  return pickTakeover({
    armed,
    reminders,
    spentIDs: await readSpentOneShots(db, armed),
    firedKeys: await readFiredKeys(db),
    definitionHashes: await readDefinitionHashes(db),
    versionHashes: await readVersionHashes(db, hashes),
  });
}

async function readHeldReason(
  db: Kysely<unknown>,
  holdSources: readonly HoldSource[],
): Promise<string | null> {
  for (const source of holdSources) {
    const [row] = await readQueryRows(
      sql`select ${source.check(sql`${conversationTaskID}`)} as held`,
      db,
      z.object({ held: z.number() }),
    );

    if (row !== undefined && row.held !== 0) {
      return source.reason;
    }
  }

  return null;
}

async function readLoggedReminders(db: Kysely<unknown>): Promise<readonly LoggedReminder[]> {
  const rows = await db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['kind', 'payload'])
    .where('kind', 'in', [
      reminderSetCodec.kind,
      reminderUpdatedCodec.kind,
      reminderCancelledCodec.kind,
    ])
    .orderBy('sequence')
    .execute();

  const newest = new Map<string, LoggedReminder>();

  for (const row of rows) {
    const payload = parseJSONObject(row.payload);

    if (row.kind === reminderCancelledCodec.kind) {
      const reminderID = reminderCancelledCodec.decode(payload).reminderID;

      newest.set(reminderID, { reminderID, hash: null, at: null });
    } else {
      const set =
        row.kind === reminderSetCodec.kind
          ? reminderSetCodec.decode(payload)
          : reminderUpdatedCodec.decode(payload);

      const at = 'at' in set.trigger ? set.trigger.at : null;

      newest.set(set.reminderID, { reminderID: set.reminderID, hash: set.hash, at });
    }
  }

  return [...newest.values()];
}

async function readFiredKeys(db: Kysely<unknown>): Promise<ReadonlySet<string>> {
  const rows = await readQueryRows(
    sql`select json_extract(payload, '$.dedupeKey') as key
      from records where kind in ('trigger.fired', 'trigger.skipped')`,
    db,
    z.object({ key: z.string().nullable() }),
  );

  return new Set(rows.flatMap((row) => (row.key === null ? [] : [row.key])));
}

async function readDefinitionHashes(
  db: Kysely<unknown>,
): Promise<ReadonlyMap<string, string | null>> {
  const rows = await db
    .$extendTables<TriggersTables>()
    .selectFrom('trigger_definitions')
    .select(['definition_id', 'definition_hash'])
    .where('source_id', '=', 'schedule')
    .execute();

  return new Map(rows.map((row) => [row.definition_id, row.definition_hash]));
}

async function readVersionHashes(
  db: Kysely<unknown>,
  hashes: readonly string[],
): Promise<ReadonlySet<string>> {
  if (hashes.length === 0) {
    return new Set();
  }

  const rows = await db
    .$extendTables<RemindersTables>()
    .selectFrom('reminder_versions')
    .select('reminder_hash')
    .where('reminder_hash', 'in', [...new Set(hashes)])
    .execute();

  return new Set(rows.map((row) => row.reminder_hash));
}
