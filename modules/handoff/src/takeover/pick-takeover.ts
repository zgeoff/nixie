import { buildInstantKey } from '@heynixie/triggers/schedule';
import type { ArmedRow } from '@heynixie/triggers/source';
import { buildReminderTriggerID, findReminderID } from '@heynixie/triggers/source';
import type { PassedOver, Refused, TakenOccurrence } from '../types';

export interface LoggedReminder {
  readonly reminderID: string;

  // the hash of the newest reminder.set or reminder.updated, or null when the newest is a cancel
  readonly hash: string | null;

  // the one-time slot that record sets, or null for a recurring or cancelled reminder
  readonly at: string | null;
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
// are checked against the log. Each fact that disagrees with the log refuses the whole takeover, so
// no reminder is taken at a wrong time or dropped without a reason.
export function pickTakeover(facts: TakeoverFacts): TakeoverPick | TakeoverPickRefusal {
  const refusal = pickProjectionRefusal(facts);

  if (refusal !== null) {
    return refusal;
  }

  const taken: TakenOccurrence[] = [];
  const passedOver: PassedOver[] = [];

  for (const row of facts.armed) {
    if (findReminderID(row.definitionID) === null) {
      passedOver.push({ definitionID: row.definitionID, reason: 'not-a-reminder' });
    } else if ('at' in row.trigger) {
      const atMs = Date.parse(row.trigger.at);
      const key = buildInstantKey(row.definitionID, atMs);
      const isSpent = facts.spentIDs.has(row.definitionID);
      const isFired = facts.firedKeys.has(key);

      if (isSpent && !isFired) {
        return buildBehind(`v1 holds the key ${key} as spent, and the log shows no firing of it`);
      }

      if (isFired && !isSpent) {
        return buildBehind(
          `the log shows that v1 already fired ${key}, and its definition is still armed`,
        );
      }

      if (isSpent) {
        passedOver.push({ definitionID: row.definitionID, reason: 'spent' });
      } else {
        const dueAtMs = row.hold?.slot === atMs ? row.hold.until : atMs;

        taken.push({
          key,
          definitionID: row.definitionID,
          reminderHash: row.definitionHash,
          dueAt: new Date(dueAtMs).toISOString(),
        });
      }
    } else {
      passedOver.push({ definitionID: row.definitionID, reason: 'recurring' });
    }
  }

  return { kind: 'picked', taken, passedOver };
}

function pickProjectionRefusal(facts: TakeoverFacts): TakeoverPickRefusal | null {
  const logged = new Map(
    facts.reminders.map((reminder) => [buildReminderTriggerID(reminder.reminderID), reminder]),
  );

  for (const row of facts.armed) {
    const refusal = pickArmedRefusal(row, logged.get(row.definitionID), facts);

    if (refusal !== null) {
      return refusal;
    }
  }

  for (const reminder of facts.reminders) {
    const refusal = pickLoggedRefusal(reminder, facts);

    if (refusal !== null) {
      return refusal;
    }
  }

  return null;
}

// An armed reminder must match the newest record of a live reminder: the same hash and, for a
// one-shot, the same slot.
function pickArmedRefusal(
  row: ArmedRow,
  reminder: LoggedReminder | undefined,
  facts: TakeoverFacts,
): TakeoverPickRefusal | null {
  if (findReminderID(row.definitionID) === null) {
    return null;
  }

  if (!facts.versionHashes.has(row.definitionHash)) {
    return {
      kind: 'refused',
      code: 'content-missing',
      reason: `the armed reminder ${row.definitionID} names a version that reminder_versions lacks`,
    };
  }

  const armedAt = 'at' in row.trigger ? row.trigger.at : null;

  if (reminder === undefined || reminder.hash !== row.definitionHash || reminder.at !== armedAt) {
    return buildBehind(`the armed definition ${row.definitionID} disagrees with the log`);
  }

  return null;
}

function buildBehind(reason: string): TakeoverPickRefusal {
  return { kind: 'refused', code: 'projection-behind', reason };
}

// A live reminder must have its version and a definition. A one-shot whose definition is retired
// must have fired or been skipped at its slot.
function pickLoggedRefusal(
  reminder: LoggedReminder,
  facts: TakeoverFacts,
): TakeoverPickRefusal | null {
  if (reminder.hash === null) {
    return null;
  }

  if (!facts.versionHashes.has(reminder.hash)) {
    return {
      kind: 'refused',
      code: 'content-missing',
      reason: `the reminder ${reminder.reminderID} names a version that reminder_versions lacks`,
    };
  }

  const definitionID = buildReminderTriggerID(reminder.reminderID);
  const armedHash = facts.definitionHashes.get(definitionID);

  const isRetiredUnfired =
    armedHash === null &&
    reminder.at !== null &&
    !facts.firedKeys.has(buildInstantKey(definitionID, Date.parse(reminder.at)));

  if (armedHash === undefined || isRetiredUnfired) {
    return buildBehind(`the trigger definitions disagree with the log about ${definitionID}`);
  }

  return null;
}
