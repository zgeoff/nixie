import type { ReminderContent, ReminderWhen } from '@heynixie/reminders';
import { collectTriggerExclusions } from '../accounts/collect-trigger-exclusions.ts';
import type {
  Excluded,
  FireFact,
  ImportedReminder,
  Refusal,
  ReminderOccurrence,
  ReminderPlan,
  ReminderRecords,
  ReminderSetter,
  V1DefinitionRow,
  V1ReminderRow,
  V1ReminderSource,
  V1VersionRow,
} from '../types.ts';
import { parseV1Instant } from '../v1-values/parse-v1-instant.ts';
import { findSetIssue } from './find-set-issue.ts';
import { parseReminderRecords, toCanonicalJSON } from './parse-reminder-records.ts';
import { pickRepeating } from './pick-repeating.ts';
import { refuse } from './refuse.ts';
import type { Refused } from './refuse.ts';

const reminderPrefix = 'reminder:';

export interface ReminderPlanOptions {
  // the zone v1 read a schedule of the owner's in, or null when v1 had none
  readonly ownerZone: string | null;
}

// Decides what each v1 reminder becomes, from every v1 fact about it. A reminder imports only when
// its row, its records, its trigger definition and its fire key agree. Any disagreement refuses,
// because a guess could deliver an occurrence twice or lose one.
export function collectReminderPlan(
  source: V1ReminderSource,
  options: ReminderPlanOptions,
): ReminderPlan {
  const records = parseReminderRecords(source.records);

  const refusals: Refusal[] = records.problems.map((detail) => ({
    code: 'reminder-state-inconsistent',
    detail,
  }));

  const excluded = new Map<string, Excluded>();
  const versions = new Map(source.versions.map((row) => [row.reminder_hash, row]));
  const definitions = new Map(source.definitions.map((row) => [row.definition_id, row]));
  const keys = new Map(source.sourceKeys.map((row) => [row.source_key, row.sequence]));
  const rows = new Map(source.reminders.map((row) => [row.reminder_id, row]));

  const reminders: ImportedReminder[] = [];

  const spentKeys = new Set<string>();
  const usedHashes = new Set<string>();
  const repeatingIDs = new Set<string>();
  const madeOnceIDs = new Set<string>();

  if (source.movesCount > 0) {
    refusals.push({
      code: 'reminder-moves-pending',
      detail: `${source.movesCount} task definitions wait to become reminders. Start v1 once so it finishes the move, stop it, take a new fingerprint and import again.`,
    });
  }

  for (const [set] of records.sets.values()) {
    if (set !== undefined && !rows.has(set.reminderID)) {
      refusals.push({
        code: 'reminder-state-inconsistent',
        detail: `reminder ${set.reminderID} has a reminder.set record (sequence ${set.sequence}) and no reminders row. Start v1 once so its projections catch up.`,
      });
    }
  }

  for (const row of source.reminders) {
    const picked = pickReminder({
      row,
      version: versions.get(row.reminder_hash),
      definition: definitions.get(`${reminderPrefix}${row.reminder_id}`),
      records,
      keys,
      headAtMs: source.headAtMs,
      options,
    });

    if (picked.kind === 'refused') {
      refusals.push(picked.refusal);
      continue;
    }

    if (picked.kind === 'left-out') {
      addExcluded(excluded, 'reminders', picked.reason, 1);
      continue;
    }

    reminders.push(picked.reminder);
    usedHashes.add(row.reminder_hash);

    const when = picked.reminder.content.when;

    if ('at' in when && picked.reminder.occurrence.kind !== 'pending') {
      spentKeys.add(buildSourceKey(row.reminder_id, when.at));
    }

    if (picked.reminder.occurrence.kind === 'repeating') {
      repeatingIDs.add(row.reminder_id);
    } else if (pickOnceSince(records, row.reminder_id) !== 0) {
      madeOnceIDs.add(row.reminder_id);
    }
  }

  for (const version of source.versions) {
    if (!usedHashes.has(version.reminder_hash)) {
      addExcluded(
        excluded,
        'reminder_versions',
        'an earlier or left-out version; its record stays in imported history',
        1,
      );
    }
  }

  const triggers = collectTriggerExclusions(source, { rows, spentKeys, repeatingIDs, madeOnceIDs });

  refusals.push(...triggers.refusals);

  for (const entry of triggers.excluded) {
    addExcluded(excluded, entry.table, entry.reason, entry.rows);
  }

  return { reminders, refusals, excluded: [...excluded.values()] };
}

interface ReminderFacts {
  readonly row: V1ReminderRow;
  readonly version: V1VersionRow | undefined;
  readonly definition: V1DefinitionRow | undefined;
  readonly records: ReminderRecords;

  // each trigger_keys key, with the sequence of the record that wrote it
  readonly keys: ReadonlyMap<string, number>;
  readonly headAtMs: number;
  readonly options: ReminderPlanOptions;
}

type Picked =
  | { readonly kind: 'imported'; readonly reminder: ImportedReminder }
  | { readonly kind: 'left-out'; readonly reason: string }
  | Refused;

// v1 gives each reminder the ID crypto.randomUUID() returns.
const v1IDPattern = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u;

// v1 writes origin conversation when its model's tool sets a reminder, and migration when its
// start-up turns a staged definition into one.
const reminderSetters = new Map<string, ReminderSetter>([
  ['conversation', 'assistant'],
  ['migration', 'system'],
]);

function pickReminder(facts: ReminderFacts): Picked {
  const row = facts.row;
  const label = `reminder ${row.short_id} (${row.reminder_id})`;
  const latest = facts.records.latest.get(row.reminder_id);
  const sets = facts.records.sets.get(row.reminder_id) ?? [];
  const [set] = sets;

  if (!v1IDPattern.test(row.reminder_id)) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} has an ID that is not the lowercase UUID v1 gives every reminder. Restore the v1 data from a backup taken by v1, and import again.`,
    );
  }

  if (sets.length > 1) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} has ${sets.length} reminder.set records, and v1 writes one. Restore the v1 data from a backup taken by v1, and import again.`,
    );
  }

  if (set === undefined || latest === undefined || set.sequence !== row.set_sequence) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} has no reminder.set record at its set sequence ${row.set_sequence}.`,
    );
  }

  if (latest.hash !== row.reminder_hash || latest.trigger !== row.trigger) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} differs from its newest record (sequence ${latest.sequence}). Start v1 once so its projections catch up.`,
    );
  }

  const trigger = parseTrigger(row.trigger);

  if (trigger.kind === 'unreadable') {
    return refuse(
      'reminder-state-inconsistent',
      `${label} has a trigger that is neither a one-time instant nor a schedule.`,
    );
  }

  if (facts.version !== undefined && facts.version.trigger !== row.trigger) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} has a version whose trigger differs from its row. Start v1 once so its projections catch up.`,
    );
  }

  if (facts.version !== undefined && buildVersionHash(facts.version) !== row.reminder_hash) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} has a version whose name, note and trigger don't hash to its reminder hash. Restore the v1 data from a backup taken by v1, and import again.`,
    );
  }

  if (trigger.kind === 'repeating' && row.state !== 'active') {
    return {
      kind: 'left-out',
      reason: 'an ended repeating reminder; its records stay in imported history',
    };
  }

  const setBy = reminderSetters.get(row.origin);

  if (setBy === undefined) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} has the origin ${JSON.stringify(row.origin)}, which v1 never writes, so nothing says who set it. Restore the v1 data from a backup taken by v1, and import again.`,
    );
  }

  const timed =
    trigger.kind === 'repeating'
      ? pickRepeating({
          ...facts,
          trigger: trigger.trigger,
          ownerZone: facts.options.ownerZone,
          label,
        })
      : pickOneTime(facts, trigger.dueAtMs, label);

  if ('refusal' in timed) {
    return timed;
  }

  const occurrence = timed.occurrence;
  const isWaiting = occurrence.kind === 'pending' || occurrence.kind === 'repeating';

  if (facts.version === undefined) {
    return isWaiting
      ? refuse(
          'reminder-text-missing',
          `${label} is still due, and v1 no longer stores its text. Cancel it in v1, or set it again there, then stop v1 and import again.`,
        )
      : {
          kind: 'left-out',
          reason:
            'a spent reminder whose text v1 no longer stores; its records stay in imported history',
        };
  }

  const content = buildReminderContent(facts.version, timed.when);

  if (content === null) {
    return isWaiting
      ? refuse(
          'reminder-text-blank',
          `${label} has a blank name and note, and v2 reminders need words. Give it a name in v1, or cancel it there, then stop v1 and import again.`,
        )
      : {
          kind: 'left-out',
          reason:
            'a spent reminder with a blank name and note; its records stay in imported history',
        };
  }

  const issue = findSetIssue(content);

  if (issue !== null) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} can't become a v2 reminder: ${issue}. Restore the v1 data from a backup taken by v1, and import again.`,
    );
  }

  return {
    kind: 'imported',
    reminder: {
      reminderID: row.reminder_id,
      shortID: row.short_id,
      content,
      setAtMs: set.atMs,
      setSequence: set.sequence,
      setBy,
      updateSequence: latest.sequence === set.sequence ? null : latest.sequence,
      occurrence,
      sourceSequences: collectSourceSequences(facts),
    },
  };
}

type Trigger =
  | { readonly kind: 'once'; readonly dueAtMs: number }
  | { readonly kind: 'repeating'; readonly trigger: unknown }
  | { readonly kind: 'unreadable' };

// v1 stores a one-time trigger as `{"at": <ISO instant with offset>}` and a repeating one as
// `{"schedule": ...}`.
function parseTrigger(text: string): Trigger {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: 'unreadable' };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return { kind: 'unreadable' };
  }

  if ('schedule' in parsed) {
    return { kind: 'repeating', trigger: parsed };
  }

  const dueAtMs =
    'at' in parsed && typeof parsed.at === 'string' ? parseV1Instant(parsed.at) : null;

  return dueAtMs !== null && dueAtMs > 0 ? { kind: 'once', dueAtMs } : { kind: 'unreadable' };
}

// v1 hashes a version's content alone: the canonical JSON of its name, note and trigger.
function buildVersionHash(version: V1VersionRow): string | null {
  let trigger: unknown;

  try {
    trigger = JSON.parse(version.trigger);
  } catch {
    return null;
  }

  const content = { name: version.name, note: version.note, trigger };

  return new Bun.CryptoHasher('sha256').update(toCanonicalJSON(content)).digest('hex');
}

interface Timed {
  readonly when: ReminderWhen;
  readonly occurrence: ReminderOccurrence;
}

function pickOneTime(facts: ReminderFacts, dueAtMs: number, label: string): Timed | Refused {
  const occurrence = pickOccurrence(facts, dueAtMs, label);

  return 'refusal' in occurrence
    ? occurrence
    : { when: { at: dueAtMs }, occurrence: occurrence.value };
}

// v1 marks an occurrence spent with its fire key, a fire or skip record, a withdrawn definition row
// (kept with no hash) and the row state. All must agree, and the row's last update must be the
// reminder's newest record.
function pickOccurrence(
  facts: ReminderFacts,
  dueAtMs: number,
  label: string,
): { readonly value: ReminderOccurrence } | Refused {
  const row = facts.row;
  const definitionID = `${reminderPrefix}${row.reminder_id}`;

  const slot = new Date(dueAtMs).toISOString();

  const keySequence = facts.keys.get(buildSourceKey(row.reminder_id, dueAtMs));

  // The times it came and passed while it still repeated say nothing of its one time.
  const onceSince = pickOnceSince(facts.records, row.reminder_id);

  const isOfOneTime = (fact: FireFact) =>
    fact.definitionID === definitionID && fact.sequence > onceSince;

  const fires = facts.records.fires.filter((fact) => isOfOneTime(fact));
  const skips = facts.records.skips.filter((fact) => isOfOneTime(fact));
  const cancels = facts.records.cancels.get(row.reminder_id) ?? [];
  const [cancel] = cancels;
  const latest = facts.records.latest.get(row.reminder_id);
  const [fire] = fires;
  const [skip] = skips;
  const definition = facts.definition;
  const isWithdrawn = definition !== undefined && definition.definition_hash === null;

  const reminderKeyCount = [...facts.keys].filter(
    ([key, sequence]) => key.startsWith(`schedule\n${definitionID}|`) && sequence > onceSince,
  ).length;

  const newestSequence = Math.max(
    latest?.sequence ?? 0,
    ...cancels.map((fact) => fact.sequence),
    ...fires.map((fact) => fact.sequence),
    ...skips.map((fact) => fact.sequence),
  );

  const disagree = `${label} is '${row.state}' in v1, but its fire key, fire, skip and cancel records and trigger disagree`;

  if (row.updated_sequence !== newestSequence) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} was last updated at sequence ${row.updated_sequence}, but its newest record is ${newestSequence}. Start v1 once so its projections catch up.`,
    );
  }

  if (cancels.length > 1) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} has ${cancels.length} reminder.cancelled records, and v1 writes at most one. Restore the v1 data from a backup taken by v1, and import again.`,
    );
  }

  const endings = [
    ...cancels.map((fact) => fact.sequence),
    ...fires.map((fact) => fact.sequence),
    ...skips.map((fact) => fact.sequence),
  ];

  if (latest !== undefined && endings.some((sequence) => sequence < latest.sequence)) {
    return refuse(
      'reminder-state-inconsistent',
      `${label} has a cancel, fire or skip record older than its newest set or update. Restore the v1 data from a backup taken by v1, and import again.`,
    );
  }

  if (row.state === 'active') {
    const isArmed =
      definition !== undefined &&
      definition.source_id === 'schedule' &&
      definition.definition_hash === row.reminder_hash &&
      definition.trigger === row.trigger;

    if (
      reminderKeyCount > 0 ||
      fire !== undefined ||
      skip !== undefined ||
      cancel !== undefined ||
      !isArmed
    ) {
      return refuse('reminder-state-inconsistent', `${disagree}, or its trigger is not armed.`);
    }

    if (definition.hold_slot !== null || definition.hold_until !== null) {
      return refuse(
        'reminder-held',
        `${label} is held in v1, so it would not fire at its own time. Let v1 deliver it, or cancel it there, then stop v1 and import again.`,
      );
    }

    return { value: { kind: 'pending', isOverdue: dueAtMs <= facts.headAtMs } };
  }

  if (row.state === 'fired') {
    if (
      fires.length !== 1 ||
      fire === undefined ||
      skip !== undefined ||
      cancel !== undefined ||
      !isWithdrawn ||
      !isSlotFact(fire, definitionID, slot) ||
      fire.definitionHash !== row.reminder_hash ||
      reminderKeyCount !== 1 ||
      keySequence !== fire.sequence ||
      row.fired_at !== fire.atMs
    ) {
      return refuse('reminder-state-inconsistent', `${disagree}.`);
    }

    return { value: { kind: 'delivered', deliveredAtMs: fire.atMs, firedSequence: fire.sequence } };
  }

  if (row.state === 'skipped') {
    if (
      skips.length !== 1 ||
      skip === undefined ||
      fire !== undefined ||
      cancel !== undefined ||
      !isWithdrawn ||
      !isSlotFact(skip, definitionID, slot) ||
      reminderKeyCount !== 1 ||
      keySequence !== skip.sequence ||
      row.fired_at !== skip.atMs
    ) {
      return refuse('reminder-state-inconsistent', `${disagree}.`);
    }

    return { value: { kind: 'skipped', skippedAtMs: skip.atMs, skippedSequence: skip.sequence } };
  }

  if (row.state === 'cancelled') {
    if (
      cancel === undefined ||
      fire !== undefined ||
      skip !== undefined ||
      reminderKeyCount > 0 ||
      !isWithdrawn
    ) {
      return refuse('reminder-state-inconsistent', `${disagree}.`);
    }

    return {
      value: {
        kind: 'cancelled',
        cancelledAtMs: cancel.atMs,
        cancelSequence: cancel.sequence,
      },
    };
  }

  return refuse(
    'reminder-state-inconsistent',
    `${label} has state '${row.state}', which v1 at the pinned version never writes.`,
  );
}

// The trigger_keys key of a one-time reminder's only slot: the source, a newline and the dedupe key.
function buildSourceKey(reminderID: string, dueAtMs: number): string {
  return `schedule\n${reminderPrefix}${reminderID}|${new Date(dueAtMs).toISOString()}`;
}

// The sequence of the change that made a repeating reminder come once: 0 for one that never repeated,
// and past every record for one that still repeats.
function pickOnceSince(records: ReminderRecords, reminderID: string): number {
  const changes = records.changes.get(reminderID) ?? [];
  const lastRepeat = changes.findLastIndex((change) => !change.trigger.startsWith('{"at":'));

  return lastRepeat === -1 ? 0 : (changes[lastRepeat + 1]?.sequence ?? Number.MAX_SAFE_INTEGER);
}

// A fire or skip of a one-time reminder covers only its one slot, from the schedule source.
function isSlotFact(fact: FireFact, definitionID: string, slot: string): boolean {
  return (
    fact.source === 'schedule' &&
    fact.dedupeKey === `${definitionID}|${slot}` &&
    fact.scheduledFor.length === 1 &&
    fact.scheduledFor.every((scheduled) => Date.parse(scheduled) === Date.parse(slot))
  );
}

// v1 took a name or a note of spaces, and v2 takes neither, so a blank one gets the other's words.
function buildReminderContent(version: V1VersionRow, when: ReminderWhen): ReminderContent | null {
  const words = [version.name, version.note].find((text) => text.trim() !== '');

  return words === undefined
    ? null
    : {
        name: version.name.trim() === '' ? words : version.name,
        note: version.note.trim() === '' ? words : version.note,
        when,
      };
}

// The reminder's own v1 records. None holds its text, which v1 kept in its version table; they are
// what forgetting the imported reminder erases. Imported conversation turns that mention it stay
// until the owner forgets them.
function collectSourceSequences(facts: ReminderFacts): readonly number[] {
  const reminderID = facts.row.reminder_id;
  const definitionID = `${reminderPrefix}${reminderID}`;

  const records = [
    ...(facts.records.changes.get(reminderID) ?? []),
    ...(facts.records.cancels.get(reminderID) ?? []),
    ...facts.records.fires.filter((fact) => fact.definitionID === definitionID),
    ...facts.records.skips.filter((fact) => fact.definitionID === definitionID),
  ];

  const deferrals = facts.records.deferrals.get(definitionID) ?? [];

  return [...records.map((fact) => fact.sequence), ...deferrals].toSorted(
    (left, right) => left - right,
  );
}

function addExcluded(
  excluded: Map<string, Excluded>,
  table: string,
  reason: string,
  rows: number,
): void {
  const id = `${table}\n${reason}`;

  excluded.set(id, { table, reason, rows: (excluded.get(id)?.rows ?? 0) + rows });
}
