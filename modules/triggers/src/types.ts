import type { Clock } from '@heynixie/clock';
import type { Schedule, Trigger } from '@heynixie/contract';
import type { CheckedTables } from '@heynixie/db/migration';
import type { Definitions, JSONObject, JSONValue, Log } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import type { readDefinitionTaskInTransaction } from '@heynixie/tasks/task';
import type { Transaction } from 'kysely';

// A definition in force that has a trigger, as the seed hands it to the arming hook.
export interface ArmedDefinition {
  readonly definitionID: string;
  readonly definitionHash: string;

  // the source of `schedule` and `at`
  readonly source: 'schedule';
  readonly target: 'task' | 'conversation';
  readonly trigger: Trigger;

  // a watermark to carry over from a trigger this one replaces, epoch milliseconds
  readonly after?: number;
}

export interface ScheduleTriggerEvent {
  readonly definitionID: string;

  // the version the source computed the event from
  readonly definitionHash: string;
  readonly kind: 'schedule' | 'at';
  readonly dedupeKey: string;

  // ISO instant: the newest slot the event covers
  readonly scheduledFor: string;

  // ISO instant the source built the event
  readonly occurredAt: string;

  // earlier slots never delivered, ISO, oldest first: the 20 newest
  readonly missed: readonly string[];

  // the full number of earlier missed slots
  readonly missedCount: number;

  // set when the source decides a skip
  readonly skip?: 'too_late' | 'catch_up_off' | 'window_closed' | 'feature_off';

  // a poll source sets outside content here
  readonly payload: null;
}

// An event of a source that names its task, such as a coding session's event. The core writes it as
// a `trigger.task_input` record on the task's thread, and reads no definition for it.
export interface TaskInputEvent {
  readonly kind: 'task_input';
  readonly taskID: string;

  // unique within the source; the core drops an event whose key it holds
  readonly dedupeKey: string;

  // ISO instant
  readonly occurredAt: string;

  // the hop of the exchange the event belongs to
  readonly hop: number;

  // true: the record wakes the task
  readonly wake: boolean;

  // the facts of the event that are no text of a person's, such as its kind and a state, which the
  // source's own projection reads; the record keeps them in its payload
  readonly facts: Readonly<Record<string, string | number | boolean | null>>;

  // the event itself, kept in the record's erasable fields
  readonly payload: JSONObject;
}

// A mailbox that a mail source reads: one that a feature owns, or one connection's at the source
// that the connection belongs to. A mail source takes the mailbox's source as its ID. An own mailbox
// takes mail while its key is in the core's list of own mailboxes.
export type Mailbox =
  | { readonly kind: 'own'; readonly key: string }
  | { readonly kind: 'connection'; readonly source: string; readonly connectionID: string }

  // a feature's own source of texts, which names its ID in the core's list of text sources
  | { readonly kind: 'source'; readonly sourceID: string };

export type ConnectionMailbox = Extract<Mailbox, { readonly kind: 'connection' }>;

// Every field is optional, and every field present must match. An empty match takes every arrival.
export interface WakeMatch {
  // addresses, or '@domain' for that domain and never a subdomain; compared without case
  readonly from?: readonly string[];

  // a substring, both sides in NFC and lowered
  readonly subject?: string;

  // the mailbox's thread ID: a short ID for the assistant's mailbox, the source's own for a connection's
  readonly thread?: string;

  // text sources only: a substring of the text, both sides in NFC and lowered
  readonly body?: string;
}

// The conversation or any task that a rule wakes.
export type WakeTarget =
  | { readonly kind: 'conversation' }
  | { readonly kind: 'task'; readonly taskID: string };

export interface WakeRuleInput {
  readonly mailbox: Mailbox;
  readonly match: WakeMatch;
  readonly target: WakeTarget;

  // the task ID of the conversation or task that set the rule
  readonly setBy: string;

  // epoch ms; null: the rule stays until it is cancelled
  readonly expiresAt: number | null;
  readonly windowMs: number;

  // 'reply': registered by a send
  readonly origin: 'tool' | 'reply';

  // epoch ms: when the rule starts to take mail. A send's reply rule starts when the send began, so
  // a reply that reaches the host before the rule is written still matches it. Absent, the rule
  // starts when it is set.
  readonly createdAt?: number;
}

export interface WakeRule extends WakeRuleInput {
  readonly ruleID: string;
  readonly shortID: string;

  // epoch ms: the clock's time when the rule was set
  readonly createdAt: number;
}

export type WakeRuleEndReason = 'cancelled' | 'task_ended' | 'connection_forgotten';

// One new mail in one mailbox, as the source read it from the host.
export interface MessageArrival {
  // the short ID of the stored mail, or the ID that the source's tools take for a connection's mail
  readonly messageID: string;
  readonly threadID: string;

  // epoch ms, the host's receive time
  readonly receivedAt: number;

  // the From address alone, lowered
  readonly from: string;
  readonly subject: string;
}

export interface MessageArrivalEvent {
  readonly kind: 'message';
  readonly mailbox: Mailbox;

  // the source's part of the key: the host's message ID, or the connection and the source's own ID for a connection's
  readonly dedupeKey: string;

  // ISO instant: when the source read it
  readonly occurredAt: string;
  readonly payload: MessageArrival;
}

// One new mail in a connection's mailbox, as the source of that connection read it.
export type ConnectionArrivalEvent = MessageArrivalEvent & { readonly mailbox: ConnectionMailbox };

// One new text from a text source, as the source read it from its provider.
export interface TextArrivalEvent {
  readonly kind: 'text';
  readonly mailbox: { readonly kind: 'source'; readonly sourceID: string };

  // the source's part of the key: the provider's message ID
  readonly dedupeKey: string;

  // ISO instant: when the source read it
  readonly occurredAt: string;
  readonly payload: TextArrival;
}

export interface TextArrival {
  // the short ID of the stored text
  readonly messageID: string;

  // the sender's number or sender name
  readonly from: string;

  // epoch ms, the provider's receive time
  readonly receivedAt: number;
  readonly body: string;

  // how coarse the provider's clock is, in ms: the text arrived within this long after its time
  readonly precisionMs: number;
}

export type TriggerEvent =
  | ScheduleTriggerEvent
  | TaskInputEvent
  | MessageArrivalEvent
  | TextArrivalEvent;

export interface TriggerBatch {
  readonly conversationClock?: { readonly intervalMs: number; readonly zone: string };
  readonly cursor: JSONValue;
  readonly events: readonly TriggerEvent[];
}

export type SourceHealth = 'running' | 'unhealthy' | 'stopped';

export interface TriggerContext {
  // the last cursor nixie committed for this source; null for the schedule source
  readonly cursor: JSONValue;
  readonly deliver: (batch: TriggerBatch) => Promise<{ readonly delivered: number }>;

  // held in memory by startTriggerSources
  readonly reportHealth: (health: SourceHealth) => void;

  // aborted at stop
  readonly signal: AbortSignal;
}

export interface TriggerSource {
  // stable across restarts, such as 'schedule'
  readonly id: string;
  readonly kind: 'schedule' | 'stream' | 'message' | 'text';

  // resolves once the source runs
  readonly start: (context: TriggerContext) => Promise<void>;

  // resolves once no tick is in flight
  readonly stop: () => Promise<void>;
}

export type RetireOneShot = (
  tx: Transaction<unknown>,
  definitionID: string,
  cause: 'one_shot_fired' | 'one_shot_skipped',
) => Promise<void>;

export interface StoredTextFields {
  readonly from: string;
  readonly body: string;
}

// The part of a log that reads one transaction's view of the records.
export type TransactionLog = Pick<Log, 'deploymentKey' | 'writer'>;

// A feature's source of texts, as the core knows it.
export interface TextSource {
  readonly sourceID: string;

  // The sender and body that the feature still holds for a text, or null once its forget has begun.
  // The core reads it in the transaction that writes an arrival or a wake, with a log whose database
  // handle is that transaction.
  readonly readFields: (log: TransactionLog, messageID: string) => Promise<StoredTextFields | null>;
}

// A feature's own mailbox, as the core knows it: the ID of the source that reads it, and the key
// that tables store for it.
export interface WakeMailSource {
  readonly source: string;
  readonly key: string;
}

export interface WakeSources {
  readonly mail: ReadonlyMap<string, string>;
  readonly texts: ReadonlyMap<string, TextSource>;
}

export interface TriggerCoreContext {
  readonly wakeSources: WakeSources;
  readonly log: Log;
  readonly readOwnerEmails?: (tx: Transaction<unknown>) => Promise<readonly string[]>;

  // the writer's clock: firedAt and recordedAt
  readonly clock: Clock;
  readonly definitions: () => Definitions;

  // health changes
  readonly logEvent: Logger;
  readonly readDefinitionTask: typeof readDefinitionTaskInTransaction;
  readonly retireOneShot: RetireOneShot;
}

// resolves 'owner' to the zone of the newest message, or to the configured default
export type ReadZone = (zone: Schedule['zone']) => Promise<string>;

interface TriggerSourceTable {
  readonly source_id: string;
  readonly cursor: string | null;
  readonly updated_sequence: number;
}

interface TriggerKeyTable {
  readonly source_key: string;
  readonly sequence: number;
}

interface TriggerDefinitionTable {
  readonly definition_id: string;
  readonly source_id: string;

  // null when the definition is withdrawn
  readonly definition_hash: string | null;
  readonly target: 'task' | 'conversation';

  // canonical JSON
  readonly trigger: string;

  // the watermark, epoch milliseconds
  readonly after: number;

  // the slot that a snooze holds and the instant its hold ends, epoch milliseconds
  readonly hold_slot: number | null;
  readonly hold_until: number | null;
  readonly updated_sequence: number;
}

interface WakeRuleTable {
  readonly rule_id: string;
  readonly short_id: string;
  readonly mailbox: string;

  // canonical JSON
  readonly match: string;
  readonly target_kind: 'conversation' | 'task';
  readonly target_task_id: string;
  readonly set_by: string;
  readonly expires_at: number | null;
  readonly window_ms: number;
  readonly origin: 'tool' | 'reply';
  readonly created_at: number;
  readonly ended_at: number | null;
  readonly end_reason: WakeRuleEndReason | null;
  readonly updated_sequence: number;
}

interface WakeRuleWindowTable {
  readonly rule_id: string;

  // the recorded time of the rule's last wake, epoch ms
  readonly last_wake_at: number;
  readonly updated_sequence: number;
}

interface WakeHeldTable {
  readonly held_key: string;
  readonly rule_id: string;
  readonly target_task_id: string;

  // the sequence of the trigger.mail_arrived record
  readonly arrived_seq: number;
}

interface WakeArrivalCleanupTable {
  // the sequence of a trigger.mail_arrived record whose key stays until no held match names it
  readonly arrived_seq: number;
}

export type TriggersTables = CheckedTables<
  Readonly<{
    trigger_sources: TriggerSourceTable;
    trigger_keys: TriggerKeyTable;
    trigger_definitions: TriggerDefinitionTable;
    wake_rules: WakeRuleTable;
    wake_rule_windows: WakeRuleWindowTable;
    wake_held: WakeHeldTable;
    wake_arrival_cleanup: WakeArrivalCleanupTable;
  }>
>;
