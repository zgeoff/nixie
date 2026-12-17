// The v1 rows the reminder importer reads, as v1 at 47e72bf47 stores them.

export interface V1ReminderRow {
  readonly reminder_id: string;
  readonly short_id: string;
  readonly reminder_hash: string;
  readonly trigger: string;
  readonly state: string;
  readonly origin: string;
  readonly set_sequence: number;
  readonly fired_at: number | null;
  readonly updated_sequence: number;
}

export interface V1VersionRow {
  readonly reminder_hash: string;
  readonly name: string;
  readonly note: string;
  readonly trigger: string;
}

export interface V1DefinitionRow {
  readonly definition_id: string;
  readonly source_id: string;
  readonly definition_hash: string | null;

  // task or conversation: what a fire wakes.
  readonly target: string;
  readonly trigger: string;
  readonly hold_slot: number | null;
  readonly hold_until: number | null;
}

// A trigger_keys row: the source, a newline and the dedupe key, and the record that wrote it.
export interface V1KeyRow {
  readonly source_key: string;
  readonly sequence: number;
}

// A v1 record whose kind the reminder importer reads: reminder.* and trigger.fired, trigger.skipped
// and trigger.deferred. Its payload is plain JSON text.
export interface V1Record {
  readonly sequence: number;
  readonly recorded_at: number;
  readonly kind: string;

  // a trust label v1 puts on a tool result; v1 leaves it null on every reminder record
  readonly content_source: string | null;
  readonly payload: string;
}

export interface V1ReminderSource {
  readonly reminders: readonly V1ReminderRow[];
  readonly versions: readonly V1VersionRow[];
  readonly definitions: readonly V1DefinitionRow[];
  readonly sourceKeys: readonly V1KeyRow[];
  readonly records: readonly V1Record[];
  readonly movesCount: number;
  readonly sourcesCount: number;

  // the time of the last v1 record, the latest instant the stopped source can vouch for
  readonly headAtMs: number;
}

// The facts the reminder and trigger records hold, by reminder.
export interface SetFact {
  readonly sequence: number;
  readonly atMs: number;
  readonly reminderID: string;
  readonly hash: string;
  readonly trigger: string;
}

export interface CancelFact {
  readonly sequence: number;
  readonly atMs: number;
  readonly reminderID: string;
}

export interface FireFact {
  readonly sequence: number;
  readonly definitionID: string;

  // the hash of the definition that fired; a skip records none
  readonly definitionHash: string | null;
  readonly source: string;
  readonly dedupeKey: string;

  // the slots the fire or skip covered, as ISO instants; a fire covers one
  readonly scheduledFor: readonly string[];
  readonly atMs: number;
}

// Every record of each reminder, by reminder ID, oldest first, so a repeated record can't hide.
export interface ReminderRecords {
  readonly sets: ReadonlyMap<string, readonly SetFact[]>;

  // each reminder.set and reminder.updated of each reminder
  readonly changes: ReadonlyMap<string, readonly SetFact[]>;

  // the newest reminder.set or reminder.updated of each reminder
  readonly latest: ReadonlyMap<string, SetFact>;
  readonly cancels: ReadonlyMap<string, readonly CancelFact[]>;
  readonly fires: readonly FireFact[];
  readonly skips: readonly FireFact[];
  readonly problems: readonly string[];
}

// What a v1 one-off reminder becomes. Every member keeps the v1 reminder ID and the original slot.
// A pending one fires once after import, at its original due time however late. A delivered one
// fired in v1 and never fires again. A skipped or cancelled one never fires.
export type ReminderOccurrence =
  | { readonly kind: 'pending'; readonly isOverdue: boolean }
  | { readonly kind: 'delivered'; readonly deliveredAtMs: number; readonly firedSequence: number }
  | { readonly kind: 'skipped'; readonly skippedAtMs: number; readonly skippedSequence: number }
  | {
      readonly kind: 'cancelled';
      readonly cancelledAtMs: number;
      readonly cancelSequence: number;
    };

export type ReminderSetter = 'assistant' | 'system';

export interface ImportedReminder {
  readonly reminderID: string;
  readonly shortID: string;

  // the v1 name, then a blank line and the note when the note adds anything
  readonly text: string;
  readonly setAtMs: number;
  readonly setSequence: number;

  // the set's actor: the assistant when v1's model set it, the system when v1's start-up moved it in
  readonly setBy: ReminderSetter;

  // the newest reminder.updated record, when the reminder changed after it was set
  readonly updateSequence: number | null;

  // the original slot, an absolute instant; never moved by the import
  readonly dueAtMs: number;

  // the v1 reminder and trigger records about this reminder, oldest first
  readonly sourceSequences: readonly number[];
  readonly occurrence: ReminderOccurrence;
}

export interface Refusal {
  readonly code: string;
  readonly detail: string;
}

export interface Excluded {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

export interface ReminderPlan {
  readonly reminders: readonly ImportedReminder[];
  readonly refusals: readonly Refusal[];

  // rows read and left out on purpose, each with its table and reason, so none is dropped silently
  readonly excluded: readonly Excluded[];
}
