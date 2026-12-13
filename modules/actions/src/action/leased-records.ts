import type { JSONObject, RecordInput, WriteTransaction } from '@heynixie/log/records';
import {
  readRecords,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import type { Lease } from '@heynixie/tasks/runner';
import { requireLease } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import { resetLease } from '@heynixie/tasks/task';
import type { ActionRow, Outcome, OwnerReason } from '../types';
import { isJSONObject } from './is-json-object';

type SettledOutcome = Exclude<Outcome, { readonly status: 'pending' }>;

export interface Settlement {
  readonly outcome: SettledOutcome;

  readonly details?: JSONObject;

  // Sealed under the outcome record's own key, in order, as its attachments.
  readonly attachments?: readonly Uint8Array<ArrayBuffer>[];
  readonly ownerReason?: OwnerReason;

  // the result record of a call that ran inside the turn, which the outcome names and never copies
  readonly resultSequence?: number;
  readonly isIntermediate?: true;
  readonly rule?: { readonly id: string; readonly revision: number } | null;
}

export interface Attempt {
  readonly lease: Lease;
  readonly action: ActionRow;
  readonly attempt: number;
}

export function buildOutcomeRecord(
  context: Pick<TasksContext, 'definitions'>,
  attempt: Pick<Attempt, 'action' | 'attempt'>,
  settlement: Settlement,
): RecordInput {
  const outcome = settlement.outcome;

  return {
    kind: 'action.outcome',
    definitions: context.definitions(),
    thread: attempt.action.task_id,
    payload: {
      actionID: attempt.action.action_id,
      tool: attempt.action.tool,
      status: outcome.status,
      ...(settlement.isIntermediate === true ? { isIntermediate: true } : {}),
      attempt: attempt.attempt,
      reason: outcome.status === 'done' ? null : outcome.reason,
      ...(settlement.ownerReason === undefined ? {} : { ownerReason: settlement.ownerReason }),
      ...(settlement.resultSequence === undefined
        ? {}
        : { resultSequence: settlement.resultSequence }),
      ...(settlement.rule === undefined || settlement.rule === null
        ? {}
        : { rule: { id: settlement.rule.id, revision: settlement.rule.revision } }),
    },
    erasable: settlement.details ?? {},
    ...(settlement.attachments === undefined ? {} : { attachments: settlement.attachments }),
  };
}

export interface LeasedRecords {
  readonly records: readonly RecordInput[];

  readonly reset: boolean;

  // the calling step's own check, after the lease check
  readonly requireUncut?: ((tx: WriteTransaction) => Promise<void>) | undefined;
}

// The sequences of the records it wrote, in order.
export function writeLeasedRecords(
  context: TasksContext,
  lease: Lease,
  leased: LeasedRecords,
): Promise<readonly number[]> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    await requireLease(tx, lease, context.clock.now());

    await leased.requireUncut?.(tx);

    const written = await writeRecordsInTransaction(tx, context.log, leased.records);

    if (leased.reset) {
      await resetLease(tx, lease);
    }

    return written.map((record) => record.sequence);
  });
}

// What the record that queued an action holds: the arguments, and the snapshot that a connector with
// more than one version of its declaration reads. That is the first attempt's snapshot once an
// attempt has started, and the queued call's before.
export interface QueuedCall {
  readonly arguments: JSONObject;
  readonly snapshotHash: string;

  // epoch ms when the queue recorded the action
  readonly queuedAtMs: number;

  // The version of the tool that the call was decided on, which the record of the call holds. Absent
  // for a tool that has no version, and for a call whose record is gone.
  readonly pinHash?: string;

  // The snapshot that supplied the declaration the call was decided under. Absent when the tool's
  // declaration came from no snapshot.
  readonly definitionsHash?: string;
}

export async function readQueuedCall(
  context: TasksContext,
  action: Pick<ActionRow, 'action_id' | 'task_id' | 'queued_sequence' | 'attempt_count'>,
): Promise<QueuedCall | null> {
  const [entry] = await readRecords(context.log, {
    afterSequence: action.queued_sequence - 1,
    limit: 1,
  });

  const erasable = entry?.record.erasable;
  const args = erasable?.status === 'readable' ? erasable.fields['arguments'] : undefined;

  if (entry === undefined || !isJSONObject(args)) {
    return null;
  }

  const firstAttempt =
    action.attempt_count === 0 ? null : await readFirstAttemptSnapshot(context, action);

  const callVersion = await readCallVersion(context, entry.record.payload['callSequence']);
  const heldVersion = await readHeldVersion(context, action);

  const version = { ...callVersion, ...heldVersion };

  return {
    arguments: args,
    snapshotHash: firstAttempt ?? entry.record.definitions.snapshotHash,
    queuedAtMs: entry.record.recordedAt.getTime(),
    ...(version.pinHash === undefined ? {} : { pinHash: version.pinHash }),
    ...(version.definitionsHash === undefined ? {} : { definitionsHash: version.definitionsHash }),
  };
}

interface CallVersion {
  readonly pinHash?: string;
  readonly definitionsHash?: string;
}

// The version of the tool that the record of a call holds: its pin hash and the snapshot of its
// declaration, each left out when the record holds none.
async function readCallVersion(context: TasksContext, callSequence: unknown): Promise<CallVersion> {
  if (typeof callSequence !== 'number') {
    return {};
  }

  const [call] = await readRecords(context.log, { afterSequence: callSequence - 1, limit: 1 });

  const payload = call?.record.sequence === callSequence ? call.record.payload : {};
  const pinHash = payload['pinHash'];
  const definitionsHash = payload['definitionsHash'];

  return {
    ...(typeof pinHash === 'string' ? { pinHash } : {}),
    ...(typeof definitionsHash === 'string' ? { definitionsHash } : {}),
  };
}

// The version of the tool that the latest question about the action was asked on, which an approval
// covers. Each field is left out when no question recorded it.
async function readHeldVersion(
  context: TasksContext,
  action: Pick<ActionRow, 'action_id' | 'task_id' | 'queued_sequence'>,
): Promise<CallVersion> {
  let afterSequence = action.queued_sequence;
  let latest: CallVersion = {};

  for (;;) {
    const entries = await readRecords(context.log, {
      afterSequence,
      thread: action.task_id,
      kinds: ['action.held'],
    });

    for (const entry of entries) {
      const payload = entry.record.payload;

      if (payload['actionID'] === action.action_id) {
        const pinHash = payload['pinHash'];
        const definitionsHash = payload['definitionsHash'];

        latest = {
          ...(typeof pinHash === 'string' ? { pinHash } : {}),
          ...(typeof definitionsHash === 'string' ? { definitionsHash } : {}),
        };
      }
    }

    const last = entries.at(-1);

    if (last === undefined) {
      return latest;
    }

    afterSequence = last.record.sequence;
  }
}

// The snapshot the record of the action's first attempt holds, which names the declaration that the
// attempt sent under. Null when no such record exists.
async function readFirstAttemptSnapshot(
  context: TasksContext,
  action: Pick<ActionRow, 'action_id' | 'task_id' | 'queued_sequence'>,
): Promise<string | null> {
  let afterSequence = action.queued_sequence;

  for (;;) {
    const entries = await readRecords(context.log, {
      afterSequence,
      thread: action.task_id,
      kinds: ['action.attempt_started'],
    });

    const first = entries.find(
      (entry) =>
        entry.record.payload['actionID'] === action.action_id &&
        entry.record.payload['attempt'] === 1,
    );

    if (first !== undefined) {
      return first.record.definitions.snapshotHash;
    }

    const last = entries.at(-1);

    if (last === undefined) {
      return null;
    }

    afterSequence = last.record.sequence;
  }
}
