import type {
  Excluded,
  Refusal,
  V1DefinitionRow,
  V1ReminderRow,
  V1ReminderSource,
} from '../types.ts';

interface ReminderFacts {
  readonly rows: ReadonlyMap<string, V1ReminderRow>;

  // the fire key of each imported one-time reminder that is spent
  readonly spentKeys: ReadonlySet<string>;

  // the imported reminders that repeat
  readonly repeatingIDs: ReadonlySet<string>;

  // the imported one-time reminders that repeated before
  readonly madeOnceIDs: ReadonlySet<string>;
}

// Decides the reminder importer's share of v1's trigger tables. The tasks importer accounts for
// every task trigger and every fire key that names one, so each row is counted once.
export function collectTriggerExclusions(
  source: V1ReminderSource,
  reminders: ReminderFacts,
): { readonly refusals: readonly Refusal[]; readonly excluded: readonly Excluded[] } {
  const refusals: Refusal[] = [];
  const excluded: Excluded[] = [];

  const taskDefinitionIDs = new Set(
    source.definitions
      .filter((definition) => definition.target === 'task')
      .map((definition) => definition.definition_id),
  );

  for (const definition of source.definitions) {
    refusals.push(...collectDefinitionRefusals(definition, reminders.rows));

    const reason = pickDefinitionReason(definition);

    if (reason !== null) {
      excluded.push({ table: 'trigger_definitions', reason, rows: 1 });
    }
  }

  for (const key of source.sourceKeys) {
    if (!taskDefinitionIDs.has(pickKeyDefinitionID(key.source_key))) {
      excluded.push({
        table: 'trigger_keys',
        reason: pickKeyReason(key.source_key, reminders),
        rows: 1,
      });
    }
  }

  if (source.sourcesCount > 0) {
    excluded.push({
      table: 'trigger_sources',
      reason: 'a source cursor that v2 scheduling does not use',
      rows: source.sourcesCount,
    });
  }

  return { refusals, excluded };
}

const reminderPrefix = 'reminder:';

function collectDefinitionRefusals(
  definition: V1DefinitionRow,
  rows: ReadonlyMap<string, V1ReminderRow>,
): readonly Refusal[] {
  const id = definition.definition_id;

  if (id.startsWith(reminderPrefix)) {
    return rows.has(id.slice(reminderPrefix.length))
      ? []
      : [
          {
            code: 'reminder-state-inconsistent',
            detail: `trigger definition ${id} names no reminder.`,
          },
        ];
  }

  return definition.definition_hash === null || definition.target === 'task'
    ? []
    : [
        {
          code: 'trigger-unsupported',
          detail: `trigger definition ${id} still wakes the conversation, and this version imports no conversation wakes. Remove its trigger in v1, stop v1 and import again.`,
        },
      ];
}

// A task trigger is the tasks importer's, and an armed conversation wake refuses.
function pickDefinitionReason(definition: V1DefinitionRow): string | null {
  if (definition.target === 'task') {
    return null;
  }

  if (definition.definition_id.startsWith(reminderPrefix)) {
    return 'a reminder trigger; the imported reminder sets its own timer';
  }

  return definition.definition_hash === null
    ? 'a withdrawn conversation wake that can never fire'
    : null;
}

// A fire key is the source, a newline and the dedupe key, which is the definition ID, a '|' and
// the slot. The tasks importer reads the definition ID the same way.
function pickKeyDefinitionID(key: string): string {
  return key.slice(key.indexOf('\n') + 1, key.lastIndexOf('|'));
}

function pickKeyReason(key: string, reminders: ReminderFacts): string {
  if (reminders.spentKeys.has(key)) {
    return 'the fire key of an imported spent reminder; the reminder imports as delivered or cancelled';
  }

  const dedupeKey = key.slice(key.indexOf('\n') + 1);
  const definitionID = pickKeyDefinitionID(key);

  const reminderID = definitionID.startsWith(reminderPrefix)
    ? definitionID.slice(reminderPrefix.length)
    : '';

  if (reminders.repeatingIDs.has(reminderID)) {
    return 'the fire key of an imported repeating reminder, which goes on from the last time v1 handled';
  }

  if (reminders.madeOnceIDs.has(reminderID)) {
    return 'the fire key of an imported one-time reminder from when it still repeated; its records stay in imported history';
  }

  return dedupeKey.startsWith(reminderPrefix)
    ? 'the fire key of a left-out reminder; its records stay in imported history'
    : 'the fire key of a mail trigger, or of a trigger v1 no longer holds; its records stay in imported history';
}
