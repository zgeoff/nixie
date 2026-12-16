import { buildInstantKey } from '@heynixie/triggers/schedule';
import type { ArmedRow } from '@heynixie/triggers/source';
import { buildReminderTriggerID, findReminderID } from '@heynixie/triggers/source';
import type { PassedOver, Refused, TakenOccurrence } from '../types';

export interface LoggedReminder {
  readonly reminderID: string;

  // the hash of the newest reminder.set or reminder.updated, or null when the newest is a cancel
  readonly hash: string | null;
}

export interface TakeoverFacts {
  readonly armed: readonly ArmedRow[];

  // the armed definitions whose key trigger_keys already holds
  readonly spentIDs: ReadonlySet<string>;

  // the dedupe keys of every trigger.fired and trigger.skipped record
  readonly firedKeys: ReadonlySet<string>;

  // each reminder the log holds, as its newest reminder record leaves it
  readonly reminders: readonly LoggedReminder[];

  // every schedule definition's hash, null once it is retired or withdrawn
  readonly definitionHashes: ReadonlyMap<string, string | null>;

  // the reminder hashes that reminder_versions holds, of those asked for
  readonly versionHashes: ReadonlySet<string>;
}

export interface TakeoverPick {
  readonly kind: 'picked';
  readonly taken: readonly TakenOccurrence[];
  readonly passedOver: readonly PassedOver[];
}

export type TakeoverPickRefusal = Refused<'content-missing' | 'projection-behind'>;

// Which armed one-time reminders the working copy takes over, after the projections they come from
// are checked against the log.
export function pickTakeover(facts: TakeoverFacts): TakeoverPick | TakeoverPickRefusal {
  const behind = pickProjectionRefusal(facts);

  if (behind !== null) {
    return behind;
  }

  const taken: TakenOccurrence[] = [];
  const passedOver: PassedOver[] = [];

  for (const row of facts.armed) {
    if (findReminderID(row.definitionID) === null) {
      passedOver.push({ definitionID: row.definitionID, reason: 'not-a-reminder' });
    } else if (!('at' in row.trigger)) {
      passedOver.push({ definitionID: row.definitionID, reason: 'recurring' });
    } else if (facts.spentIDs.has(row.definitionID)) {
      passedOver.push({ definitionID: row.definitionID, reason: 'spent' });
    } else {
      const atMs = Date.parse(row.trigger.at);
      const key = buildInstantKey(row.definitionID, atMs);

      if (facts.firedKeys.has(key)) {
        return {
          kind: 'refused',
          code: 'projection-behind',
          reason: `the log shows that v1 already fired ${key}, and its definition is still armed`,
        };
      }

      const dueAtMs = row.hold?.slot === atMs ? row.hold.until : atMs;

      taken.push({
        key,
        definitionID: row.definitionID,
        reminderHash: row.definitionHash,
        dueAt: new Date(dueAtMs).toISOString(),
      });
    }
  }

  return { kind: 'picked', taken, passedOver };
}

function pickProjectionRefusal(facts: TakeoverFacts): TakeoverPickRefusal | null {
  for (const row of facts.armed) {
    if (findReminderID(row.definitionID) !== null && !facts.versionHashes.has(row.definitionHash)) {
      return {
        kind: 'refused',
        code: 'content-missing',
        reason: `the armed reminder ${row.definitionID} names a version that reminder_versions lacks`,
      };
    }
  }

  for (const reminder of facts.reminders) {
    const definitionID = buildReminderTriggerID(reminder.reminderID);
    const armedHash = facts.definitionHashes.get(definitionID);

    if (reminder.hash !== null && !facts.versionHashes.has(reminder.hash)) {
      return {
        kind: 'refused',
        code: 'content-missing',
        reason: `the reminder ${reminder.reminderID} names a version that reminder_versions lacks`,
      };
    }

    const isBehind =
      reminder.hash === null
        ? armedHash !== undefined && armedHash !== null
        : armedHash === undefined || (armedHash !== null && armedHash !== reminder.hash);

    if (isBehind) {
      return {
        kind: 'refused',
        code: 'projection-behind',
        reason: `the trigger definitions disagree with the log about the reminder ${reminder.reminderID}`,
      };
    }
  }

  return null;
}
