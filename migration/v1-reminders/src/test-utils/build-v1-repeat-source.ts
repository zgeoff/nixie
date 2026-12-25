import { toCanonicalJSON } from '../plan/parse-reminder-records.ts';
import type { V1Record, V1ReminderSource } from '../types.ts';
import { buildV1ReminderSource } from './build-v1-reminder-source.ts';

export interface MockRepeat {
  readonly reminderID: string;
  readonly shortID: string;
  readonly name: string;
  readonly note: string;
  readonly schedule: Readonly<Record<string, unknown>>;
  readonly setAtMs: number;

  // when each fire came, oldest first
  readonly firedAt: readonly string[];

  // the newest time v1 handled, which a skip sets ahead of now
  readonly after: string;

  // the time a snooze holds, and until when
  readonly hold: { readonly slot: string; readonly until: string } | null;
}

// Plain v1 data for repeating reminders that are active, written the way v1 at the pinned version
// writes them: the reminder.set record, a fire record and a fire key for each time it came, and a
// trigger.deferred record for a snooze.
export function buildV1RepeatSource(
  repeats: readonly MockRepeat[],
  afterSequence = 0,
): V1ReminderSource {
  const records: V1Record[] = [];

  const add = (kind: string, atMs: number, payload: Readonly<Record<string, unknown>>): number => {
    const sequence = afterSequence + records.length + 1;

    records.push({
      sequence,
      recorded_at: atMs,
      kind,
      content_source: null,
      payload: JSON.stringify(payload),
    });

    return sequence;
  };

  const rows = repeats.map((repeat) => {
    const trigger = { schedule: repeat.schedule };
    const stored = toCanonicalJSON(trigger);
    const definitionID = `reminder:${repeat.reminderID}`;

    const hash = new Bun.CryptoHasher('sha256')
      .update(toCanonicalJSON({ name: repeat.name, note: repeat.note, trigger }))
      .digest('hex');

    const setSequence = add('reminder.set', repeat.setAtMs, {
      reminderID: repeat.reminderID,
      shortID: repeat.shortID,
      hash,
      trigger,
      origin: 'conversation',
    });

    const sourceKeys = repeat.firedAt.map((firedAt) => {
      const dedupeKey = `${definitionID}|${firedAt.slice(0, 16)}`;

      const sequence = add('trigger.fired', Date.parse(firedAt), {
        definitionID,
        definitionHash: hash,
        source: 'schedule',
        dedupeKey,
        kind: 'schedule',
        scheduledFor: firedAt,
        firedAt,
        isCatchUp: false,
        skipped: [],
        skippedCount: 0,
      });

      return { source_key: `schedule\n${dedupeKey}`, sequence };
    });

    const updatedSequence = sourceKeys.at(-1)?.sequence ?? setSequence;

    if (repeat.hold !== null) {
      add('trigger.deferred', repeat.setAtMs, { definitionID, ...repeat.hold });
    }

    return {
      sourceKeys,
      reminder: {
        reminder_id: repeat.reminderID,
        short_id: repeat.shortID,
        reminder_hash: hash,
        trigger: stored,
        state: 'active',
        origin: 'conversation',
        set_sequence: setSequence,
        fired_at: null,
        updated_sequence: updatedSequence,
      },
      version: { reminder_hash: hash, name: repeat.name, note: repeat.note, trigger: stored },
      definition: {
        definition_id: definitionID,
        source_id: 'schedule',
        definition_hash: hash,
        target: 'conversation',
        trigger: stored,
        after: Date.parse(repeat.after),
        hold_slot: repeat.hold === null ? null : Date.parse(repeat.hold.slot),
        hold_until: repeat.hold === null ? null : Date.parse(repeat.hold.until),
      },
    };
  });

  return {
    ...buildV1ReminderSource([]),
    reminders: rows.map((row) => row.reminder),
    versions: rows.map((row) => row.version),
    definitions: rows.map((row) => row.definition),
    sourceKeys: rows.flatMap((row) => row.sourceKeys),
    records,
    headAtMs: Math.max(0, ...records.map((record) => record.recorded_at)),
  };
}
