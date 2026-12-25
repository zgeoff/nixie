import type {
  V1DefinitionRow,
  V1KeyRow,
  V1Record,
  V1ReminderRow,
  V1ReminderSource,
  V1VersionRow,
} from '../types.ts';

export interface MockOneOff {
  readonly reminderID: string;
  readonly shortID: string;
  readonly name: string;
  readonly note: string;
  readonly at: string;
  readonly setAtMs: number;

  // what v1 did to the slot after the set; each adds the records and keys v1 writes for it
  readonly after: 'nothing' | 'fired' | 'skipped' | 'cancelled';
  readonly firedAt?: string;

  // conversation when v1's model set it, the default; migration when v1's start-up moved it in
  readonly origin?: 'conversation' | 'migration';
}

// Plain v1 data for one-time reminders, written the way v1 at the pinned version writes them: the
// reminder.set record, the reminders row, the version and the definition, then the fire key and
// records of what happened to the slot. A spent or cancelled reminder's definition is withdrawn.
export function buildV1ReminderSource(
  oneOffs: readonly MockOneOff[],
  overrides: Partial<V1ReminderSource> = {},
  afterSequence = 0,
): V1ReminderSource {
  const reminders: V1ReminderRow[] = [];
  const versions: V1VersionRow[] = [];
  const definitions: V1DefinitionRow[] = [];
  const sourceKeys: V1KeyRow[] = [];
  const records: V1Record[] = [];
  const source = { reminders, versions, definitions, sourceKeys, records };
  let sequence = afterSequence;

  for (const oneOff of oneOffs) {
    const hash = new Bun.CryptoHasher('sha256')
      .update(JSON.stringify({ name: oneOff.name, note: oneOff.note, trigger: { at: oneOff.at } }))
      .digest('hex');

    const trigger = JSON.stringify({ at: oneOff.at });
    const definitionID = `reminder:${oneOff.reminderID}`;
    const atMs = Date.parse(oneOff.at);
    const dedupeKey = `${definitionID}|${Number.isNaN(atMs) ? oneOff.at : new Date(atMs).toISOString()}`;
    const setSequence = ++sequence;

    source.records.push({
      sequence: setSequence,
      recorded_at: oneOff.setAtMs,
      kind: 'reminder.set',
      content_source: null,
      payload: JSON.stringify({
        reminderID: oneOff.reminderID,
        shortID: oneOff.shortID,
        hash,
        trigger: { at: oneOff.at },
        origin: oneOff.origin ?? 'conversation',
      }),
    });

    source.versions.push({ reminder_hash: hash, name: oneOff.name, note: oneOff.note, trigger });

    const firedAtMs = oneOff.firedAt === undefined ? null : Date.parse(oneOff.firedAt);

    const state = { nothing: 'active', fired: 'fired', skipped: 'skipped', cancelled: 'cancelled' }[
      oneOff.after
    ];

    if (oneOff.after === 'fired' || oneOff.after === 'skipped') {
      const firedAt = oneOff.firedAt ?? oneOff.at;

      const firePayload =
        oneOff.after === 'fired'
          ? {
              definitionID,
              definitionHash: hash,
              source: 'schedule',
              dedupeKey,
              kind: 'at',
              scheduledFor: oneOff.at,
              firedAt,
              isCatchUp: false,
              skipped: [],
              skippedCount: 0,
            }
          : {
              definitionID,
              source: 'schedule',
              dedupeKey,
              scheduledFor: [oneOff.at],
              count: 1,
              reason: 'task_held',
              recordedAt: firedAt,
            };

      const fireSequence = ++sequence;

      source.records.push({
        sequence: fireSequence,
        recorded_at: Date.parse(firedAt),
        kind: oneOff.after === 'fired' ? 'trigger.fired' : 'trigger.skipped',
        content_source: null,
        payload: JSON.stringify(firePayload),
      });

      source.sourceKeys.push({ source_key: `schedule\n${dedupeKey}`, sequence: fireSequence });
    }

    if (oneOff.after === 'cancelled') {
      source.records.push({
        sequence: ++sequence,
        recorded_at: oneOff.setAtMs + 1000,
        kind: 'reminder.cancelled',
        content_source: null,
        payload: JSON.stringify({ reminderID: oneOff.reminderID, shortID: oneOff.shortID }),
      });
    }

    source.reminders.push({
      reminder_id: oneOff.reminderID,
      short_id: oneOff.shortID,
      reminder_hash: hash,
      trigger,
      state,
      origin: oneOff.origin ?? 'conversation',
      set_sequence: setSequence,
      fired_at:
        oneOff.after === 'fired' || oneOff.after === 'skipped'
          ? (firedAtMs ?? Date.parse(oneOff.at))
          : null,
      updated_sequence: sequence,
    });

    source.definitions.push({
      definition_id: definitionID,
      source_id: 'schedule',
      definition_hash: oneOff.after === 'nothing' ? hash : null,
      target: 'conversation',
      trigger,
      after: oneOff.setAtMs,
      hold_slot: null,
      hold_until: null,
    });
  }

  return {
    ...source,
    movesCount: 0,
    sourcesCount: 0,
    headAtMs: Math.max(0, ...source.records.map((record) => record.recorded_at)),
    ...overrides,
  };
}
