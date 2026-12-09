import type { BudgetsContext } from '@heynixie/budgets';
import type { Clock } from '@heynixie/clock';
import type { Trigger, taskMessageKindSchema } from '@heynixie/contract';
import type { CheckedTables } from '@heynixie/db/migration';
import type {
  Definitions,
  JSONObject,
  Log,
  LogRecord,
  RecordInput,
  RecordKind,
} from '@heynixie/log/records';
import type { ResumeState, TaskState } from '@heynixie/task-control';
import type { HarnessCapability } from '@heynixie/wire/guest';
import type { Expression, Kysely, RawBuilder, Transaction } from 'kysely';
import type { z } from 'zod';
import type { ReportShape } from './report/types';
import type { ProbeAuthorityMoved, RunLimits, RunSettings, TaskRun } from './run/types';
import type { RunnerAction, TaskRunnerRegistry } from './runner/types';
import type { TaskMessageRequest } from './task/message/plan-task-message';

export interface TasksContext {
  readonly log: Log;
  readonly clock: Clock;
  readonly definitions: () => Definitions;

  // what a purchase at the queue charges and a failed or cancelled action credits; absent, the
  // deployment holds no budgets
  readonly budgets?: BudgetsContext;

  // what a claim and the end of a task run read: the report defaults, the meters and the hop limit
  readonly runSettings: RunSettings;

  // Withdraws the open proposals that a task made, in the transaction that stops it. The server
  // builds it, because tasks depends on no proposals family; absent, a stop withdraws none.
  readonly withdrawTaskProposals?: (tx: Transaction<unknown>, taskID: string) => Promise<void>;
  readonly probeAuthorityMoved?: ProbeAuthorityMoved;

  // the runner of each task: the definitions, built once before any part starts
  readonly runners: TaskRunnerRegistry;

  // the version a definition hash names, or null when no row holds it. A caller inside a write
  // transaction passes it as the handle, so the read does not wait on that transaction.
  readonly readDefinitionVersion: ReadDefinitionVersion;
  readonly readDefinitionRunPolicy: ReadDefinitionRunPolicy;

  // the next fire of a definition as an ISO instant, or null when no slot is left. The triggers
  // module builds it.
  readonly readDefinitionNextFire: ReadDefinitionNextFire;

  // queues runner actions in the caller's write transaction. The actions module builds it, because
  // tasks depends on no queue; a context without it can queue none.
  readonly queueRunnerActions?: QueueRunnerActions;
}

// Writes one action.queued record per action on the task's thread, and returns each action's ID in
// order; an action that repeats an earlier one returns that one's ID. `stepKey` is the step that
// caused them: the stepping task's, or the start's calling step, or a label for a stop.
export type QueueRunnerActions = (
  tx: Transaction<unknown>,
  request: QueueRunnerActionsRequest,
) => Promise<readonly string[]>;

export interface QueueRunnerActionsRequest {
  readonly taskID: string;
  readonly stepKey: string;
  readonly actions: readonly RunnerAction[];
}

export interface DefinitionVersion {
  readonly definitionID: string;
  readonly name: string;
  readonly brief: string;

  // '' when the folder holds no instructions.md
  readonly instructions: string;

  // null: the model profile of the model role task
  readonly model: string | null;
  readonly profile: string | null;
  readonly persona: TaskPersona;
  readonly memory: TaskMemory;
  readonly log: TaskLog;
  readonly tools: readonly string[];

  // the skills a run of the version may use: none when the file lists none
  readonly skills: readonly string[];
  readonly context: 'fresh' | 'continuing';
  readonly wakeable: boolean;

  // the short IDs of the connections each connector tool of the list is pinned to, for the life of a
  // task run of this version; a tool the map leaves out reaches every live connection
  readonly connections: Readonly<Record<string, readonly string[]>>;

  // null: the definition fires by no trigger
  readonly trigger: Trigger | null;
}

export type ReadDefinitionVersion = (
  db: Kysely<unknown>,
  definitionHash: string,
) => Promise<DefinitionVersion | null>;

// What a task run of a definition's version pins when it opens, and what the end of a step reads.
export interface DefinitionRunPolicy {
  // null: the definition declares none, and the claim takes the default for a definition
  readonly report: TaskReport | null;
  readonly reportShape: ReportShape | null;
  readonly wakeable: boolean;
  readonly limits: RunLimits;
}

export type ReadDefinitionNextFire = (
  db: Kysely<unknown>,
  definitionID: string,
) => Promise<string | null>;

export type ReadDefinitionRunPolicy = (
  db: Kysely<unknown>,
  taskID: string,
  definitionHash: string,
) => Promise<DefinitionRunPolicy | null>;

export type {
  ResumeState,
  TaskControl,
  TaskControlRefusal,
  TaskState,
} from '@heynixie/task-control';

export type LeaseKind = 'task' | 'action';

// The holds that the core owns. A feature adds more through holdSources.
export type CoreHoldReason = 'ended' | 'nixie' | 'limit' | 'task';

// In order of precedence: the first that holds is the reason of the gate. ended: done, stopped,
// failed or closed. A hold that a feature adds follows, whatever the exemptions. nixie: nixie is
// paused and the task isn't exempt. limit: a limit was reached and nothing raised it. task: paused.
export type TaskHoldReason = string;

// A hold that a feature adds to the gate: the feature fills the list, and the gate names none. A
// task it holds waits, whatever the exemptions of nixie's pause.
export interface HoldSource {
  readonly reason: string;

  // 1 when the hold stands on the task and 0 when it does not, as an SQL expression over the
  // column that holds the task's ID
  readonly check: (taskID: Expression<unknown>) => RawBuilder<unknown>;

  // the recorded time of the record that put the task in the hold, or null when none stands
  readonly readSince: (db: Kysely<unknown>, taskID: string) => Promise<number | null>;
}

// since: the recorded time, in epoch ms, of the record that put the task in its present hold
export type TaskGate =
  | { readonly open: true }
  | { readonly open: false; readonly reason: TaskHoldReason; readonly since: number };

// Which holds stand on a task, each read on its own, so a caller whose rule differs by reason sees
// a hold that an earlier reason outranks.
export type TaskHolds = Readonly<Record<CoreHoldReason, boolean>> &
  Readonly<Record<string, boolean>>;

// task_claim: a claim of a task. action: the claim of an action and each attempt it starts.
// conversation_trigger: a trigger that targets the conversation, which heeds only nixie's pause and
// the spending stop.
export type GateCaller = 'task_claim' | 'action' | 'conversation_trigger';

export interface Lease {
  readonly kind: LeaseKind;
  readonly workID: string;
  readonly holder: string;
  readonly generation: number;
  readonly epoch: number;
  readonly expiresAt: number;
}

export interface TaskClaim {
  readonly lease: Lease;
  readonly stepKey: string;
  readonly wake: StepWake;
}

export interface StartedClaim extends TaskClaim {
  readonly startSequence: number;
}

export type TaskMessageKind = z.infer<typeof taskMessageKindSchema>;

export type TaskWaitState = 'none' | 'open' | 'answered' | 'released';

export type WakeCause =
  | { readonly kind: 'owner' }
  | { readonly kind: 'timer' }
  | { readonly kind: 'event' }
  | { readonly kind: 'task'; readonly taskID: string }
  | { readonly kind: 'carried' };

export interface StepWake {
  readonly hop: number;
  readonly cause: WakeCause;
}

export interface TaskProfile {
  readonly taskID: string;
  readonly name: string;
  readonly brief: string;
  readonly wakeable: boolean;

  // who a message from the task speaks as: the conversation, a task with the persona, or a task
  // without it
  readonly speaker: TaskSpeaker;
}

export type TaskSpeaker = 'conversation' | 'persona_task' | 'plain_task';

export type TaskPersona = 'default' | 'none';

// `read` gives the task the memory read tools. `self_notes` gives it those and the self-note writes
// of the assistant. Only a task definition grants it.
export type TaskMemory = 'none' | 'read' | 'self_notes';

export type TaskReport = 'wake' | 'next_turn' | 'none';

// A meter's limit, or null when the task run has none on that meter.
export interface TaskLimits {
  readonly turns: number | null;
  readonly dollars: number | null;
}

export interface TaskUsage {
  readonly turns: number;
  readonly dollars: number;
}

export type TaskLog = 'own' | 'conversation';

export interface TaskRunOptions {
  readonly model: string | null;

  readonly profile: string | null;
  readonly persona: TaskPersona;
  readonly memory: TaskMemory;
  readonly log: TaskLog;
  readonly tools: readonly string[];
  readonly report: TaskReport;
  readonly limits: TaskLimits;

  // the report shape that the start declared, which a task run pins at its claim
  readonly reportShape?: ReportShape;

  // The short IDs of the connections each tool of the list may use, copied from the run that started
  // the task, so a task never reaches a connection its starter could not. A tool the map leaves
  // out reaches every live connection.
  readonly connectionPins?: Readonly<Record<string, readonly string[]>>;

  // the skills the start named, each on its starter's own list; absent when it named none
  readonly skills?: readonly string[];
}

export interface TaskModelChoice {
  readonly name: string;
  readonly profile: string;
  readonly description: string;

  // what a task needs that the harness of the model's profile lacks
  readonly missing: readonly HarnessCapability[];
}

export interface TaskStartBounds {
  readonly models: readonly TaskModelChoice[];

  // the limits a start takes when it sets none, and the most it may ask for; a null meter has no
  // default limit or no max
  readonly limits: { readonly default: TaskLimits; readonly max: TaskLimits };

  readonly memoryTools: {
    readonly read: readonly string[];
    readonly write: readonly string[];
  };
  readonly conversationTools: readonly string[];

  // how a task reports when its start sets no report
  readonly reportDefaults: RunSettings['reportDefaults'];
}

// What a record's renderer is given beside the record: the time as the inbox shows it, the owner's
// name, and the source of the IDs that fence untrusted text.
export interface InboxRenderContext {
  readonly at: string;
  readonly ownerName: string;
  readonly mint: () => string;

  // what the kind's read fetched beside the record, or undefined for a kind with no read
  readonly extra?: unknown;
}

// A kind of inbox record that a feature adds: whether it wakes the task, and how the inbox shows it.
// The feature fills the list; the inbox names none.
export interface InboxKind {
  readonly kind: string;

  // whether a record of the kind is in the inbox at all, when only some are; absent means each is
  readonly isInbox?: (payload: LogRecord['payload']) => boolean;
  readonly wakes: (payload: LogRecord['payload']) => boolean;

  // reads what the message shows beside its record, such as an earlier record
  readonly read?: (context: Pick<TasksContext, 'log'>, record: LogRecord) => Promise<unknown>;
  readonly render: (record: LogRecord, context: InboxRenderContext) => string;
}

export interface TaskMessaging {
  readonly directory: readonly TaskProfile[];

  // the profiles of tasks in no directory, which only labels read
  readonly unlisted: readonly TaskProfile[];
  readonly hopLimit: number;
  readonly ownerName: string;
  readonly agentName: string | null;
}

export interface StepErrored {
  readonly taskID: string;
  readonly stepKey: string;
  readonly errors: number;
  readonly errorLimit: number;
  readonly nextState: 'ready' | 'waiting' | 'failed';

  readonly retryAt: number;
  readonly error: unknown;
}

export interface StepResult {
  readonly next: 'continue' | 'wait' | 'hold' | 'done';

  // what a runner tells the end of a task run: whether the step did work, a limit that it reached,
  // and the report that a runner with no model writes in place of a task.report call
  readonly run?: {
    readonly activity: 'worked' | 'none';
    readonly limit?: {
      readonly meter: 'turns' | 'dollars';
      readonly used: number;
      readonly limit: number;
    };
    readonly report?: {
      readonly summary: string;
      readonly fields?: JSONObject;

      // true: the summary is outside content, and the report message is marked so
      readonly outside?: true;
    };
  };
  readonly records: readonly RecordInput[];

  // true with `next: 'done'`: the task is over, so a report of this step leaves it done. Without
  // it, a started task that reported waits for its starter's next message.
  readonly isFinal?: true;
  readonly acknowledged: readonly number[];
  readonly timers?: readonly { readonly dueAt: number }[];

  // queued in the commit's transaction, after its lease check
  readonly actions?: readonly RunnerAction[];

  // written in the commit's transaction through the task message write, with the hop-limit hold,
  // the waits and the wake that every task message gets; `from` is the stepping task. `senderHop`
  // is the hop the message counts from, and defaults to the step's own.
  readonly messages?: readonly StepMessage[];

  // the proposals that the step raised and its task now waits on: the commit opens one wait for
  // each, however many times the list names it
  readonly waits?: readonly StepWait[];

  readonly sessionBoundary?: string | null;

  // set by a step that the gate held for the spending stop before its turn: the step commits
  // nothing and frees its lease
  readonly isHeld?: true;

  // runs in the commit's transaction after its lease check: a result it returns commits in place of
  // this one, and null keeps this one. Its result sends messages only when this one does.
  readonly resolveInCommit?: (tx: Transaction<unknown>) => Promise<StepResult | null>;
}

interface StepWait {
  readonly proposalID: string;
}

export type StepMessage = Omit<TaskMessageRequest, 'from'> & { readonly senderHop?: number };

export interface StepInput {
  // the open task run, or null for a task with none, such as the conversation
  readonly run: TaskRun | null;

  readonly taskID: string;
  readonly stepKey: string;

  readonly lease: Lease;
  readonly inbox: readonly LogRecord[];

  readonly wake: StepWake;

  readonly sessionBoundary: string | null;

  readonly signal: AbortSignal;

  readonly interrupt: AbortSignal;
}

export type RunStep = (input: StepInput) => Promise<StepResult>;

export interface SandboxCleanup {
  readonly removeStaleSandboxes: () => Promise<void>;
}

export type FaultPointID =
  | 'claim.before'
  | 'claim.after'
  | 'trigger.batch.before'
  | 'trigger.batch.after'
  | 'renew.before'
  | 'renew.after'
  | 'step.commit.before'
  | 'step.commit.after'
  | 'queue.commit.before'
  | 'queue.commit.after'
  | 'attempt.record.after'
  | 'attempt.admit.before'
  | 'attempt.result.before'
  | 'attempt.result.after'
  | 'timer.fire.before'
  | 'control.commit.before'
  | 'proposal.commit.after'
  | 'consume.commit.before'
  | 'policy.recheck.after'
  | 'defer.commit.after'
  | 'lapse.commit.before'
  | 'inbox.write.after'
  | 'task_list.read.after'
  | 'turn.reply.after'
  | 'time.now.running'
  | 'restart_sweep.step.1'
  | 'restart_sweep.step.2'
  | 'restart_sweep.step.3'
  | 'restart_sweep.step.4'
  | 'restart_sweep.step.5'
  | 'recovery.pause.committed'
  | 'recovery.pause.marker_cleared'
  | 'sigterm.grace'
  | 'memory.recall.ranked'
  | 'memory.recall.checked'
  | 'memory.lapse.read'
  | 'memory.approval.opened'
  | 'memory.purge.keys_created'
  | 'memory.purge.closed'
  | 'memory.purge.keys_removed'
  | 'erasure.begun'
  | 'erasure.sandboxes_destroyed'
  | 'erasure.revoked'
  | 'erasure.keys_removed'
  | 'erasure.cleaned'
  | 'erasure.turn_inputs_removed'
  | 'backup.set.copied'
  | 'session.checked'
  | 'rule_change.started';

export interface FaultPointContext {
  readonly kind:
    | LeaseKind
    | 'session'
    | 'rule'
    | 'recovery'
    | 'restart_sweep'
    | 'pool'
    | 'memory'
    | 'erasure'
    | 'backup'
    | 'trigger'
    | 'proposal';
  readonly id: string | null;
}

export type FaultPointHandler = (
  id: FaultPointID,
  context: FaultPointContext,
) => Promise<void> | void;

interface TaskTable {
  readonly task_id: string;
  readonly is_conversation: number;
  readonly state: TaskState;
  readonly read_cursor: number;
  readonly last_inbox_sequence: number;
  readonly committed_steps: number;
  readonly started_step_key: string | null;
  readonly step_errors: number;
  readonly claimable_at: number;
  readonly session_boundary: string | null;
  readonly step_hop: number;
  readonly started_by: string | null;
  readonly start_step: string | null;
  readonly definition_id: string | null;
  readonly definition_hash: string | null;
  readonly pause_requested: number;
  readonly resume_state: ResumeState | null;
  readonly created_sequence: number;
  readonly updated_sequence: number;
}

interface TimerTable {
  readonly timer_id: string;
  readonly task_id: string;
  readonly due_at: number;
  readonly set_sequence: number;
  readonly fired_at: number | null;
  readonly fired_sequence: number | null;
  readonly withdrawn_sequence: number | null;
}

interface LeaseTable {
  readonly kind: LeaseKind;
  readonly work_id: string;
  readonly holder: string | null;
  readonly expires_at: number | null;
  readonly epoch: number;
  readonly generation: number;
}

interface InboxRecordTable {
  readonly sequence: number;
  readonly recorded_at: number;
  readonly thread: string | null;
  readonly kind: RecordKind;
  readonly payload: string;
}

interface TaskMessageTable {
  readonly message_id: string;
  readonly from_task: string;
  readonly to_task: string;
  readonly kind: TaskMessageKind;
  readonly reply_to: string | null;
  readonly wait_state: TaskWaitState;
  readonly sent_sequence: number;
}

interface TaskWaitTable {
  readonly wait_id: string;
  readonly task_id: string;
  readonly proposal_id: string;
  readonly wait_state: 'open' | 'answered' | 'released';
  readonly opened_sequence: number;

  // the record whose close of the wait wakes its task; null while the wait is open, and for a close
  // that wakes nothing
  readonly woke_sequence: number | null;
}

interface TaskRunTable {
  readonly run_id: string;
  readonly task_id: string;
  readonly opened_sequence: number;
  readonly started_at: number;
  readonly definition_id: string | null;
  readonly opened: string;
  readonly report_id: string | null;
  readonly ended_sequence: number | null;
  readonly ended_at: number | null;
  readonly ended: string | null;
}

interface PauseTable {
  readonly id: number;
}

interface PauseExemptionTable {
  readonly task_id: string;
  readonly exempt_sequence: number;
}

export type TaskRow = TaskTable;

// Kysely's table map needs an index signature, which an interface lacks.
export interface ClaimCandidate {
  readonly workID: string;
  readonly taskID: string;

  // an action whose attempt has started runs on while its task is held for task or limit
  readonly isStarted?: boolean;
}

export type TasksTables = CheckedTables<
  Readonly<{
    tasks: TaskTable;
    timers: TimerTable;
    leases: LeaseTable;
    records: InboxRecordTable;
    task_messages: TaskMessageTable;
    task_waits: TaskWaitTable;
    task_runs: TaskRunTable;
    nixie_pause: PauseTable;
    pause_exemptions: PauseExemptionTable;
  }>,
  'records' | 'nixie_pause' | 'pause_exemptions'
>;
