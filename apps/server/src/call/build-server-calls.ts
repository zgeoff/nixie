import type { Call, CallsContext, RingPush, SpeechLayer, VoiceConfig } from '@heynixie/calls';
import {
  buildCallRuntime,
  defaultVoicePrompt,
  readVoiceDefinitions,
  renderNoSummaryReport,
} from '@heynixie/calls';
import type { NoticeSend } from '@heynixie/channels';
import { readPushSubscriptions, sendRingNotice } from '@heynixie/channels';
import type { Clock } from '@heynixie/clock';
import type { Definitions, Log, WriteTransaction } from '@heynixie/log/records';
import type { Logger } from '@heynixie/logger';
import type { QuietHours } from '@heynixie/proposals';
import { writeCallTask } from '@heynixie/tasks/runner';
import type { TaskMessaging, TaskState, TasksContext, TasksTables } from '@heynixie/tasks/task';
import {
  conversationTaskID,
  writeTaskControl,
  writeTaskControlInTransaction,
  writeTaskMessageInTransaction,
} from '@heynixie/tasks/task';
import { readQuietEndMs } from '../channels/read-quiet-end-ms';
import type { InForce } from '../types';

export interface ServerCallsOptions {
  readonly log: Log;
  readonly clock: Clock;
  readonly definitions: () => Definitions;
  readonly budgets: CallsContext['budgets'];
  readonly inForce: InForce;

  readonly voice: VoiceConfig;
  readonly logEvent: Logger;

  // null where the server wires no adapter, as when the voice credential is missing
  readonly speech: SpeechLayer | null;

  // the conversation's place in the task directory, which a call's report goes to
  readonly messaging: Pick<TaskMessaging, 'directory' | 'hopLimit'>;

  // the web push sender and the client's origin that a ring links to, or null when the config has
  // no `channels.push` section
  readonly ring: { readonly send: NoticeSend; readonly clientURL: string } | null;

  // the config's quiet hours, which hold a ring unless the voice config lets it through
  readonly quietHours: QuietHours | undefined;
  readonly readZone: () => Promise<string>;

  // what the call's task and the cut of its turn need
  readonly tasks: Pick<
    TasksContext,
    'log' | 'clock' | 'definitions' | 'runSettings' | 'runners' | 'queueRunnerActions'
  >;
}

// The calls module's context. `calls.start` answers SPEECH_UNAVAILABLE for a configured voice
// while `speech` is null.
export function buildServerCalls(options: ServerCallsOptions): CallsContext {
  return {
    log: options.log,
    clock: options.clock,
    definitions: options.definitions,
    logEvent: options.logEvent,
    budgets: options.budgets,
    voice: options.voice,
    speech: options.speech,
    readVoiceDefinitions: () => readVoiceDefinitions(options.inForce.read()?.sections ?? {}),
    createTask: (tx, input) => writeCallTask(tx, options.tasks, input),
    readInstructions: () => Promise.resolve(defaultVoicePrompt),
    interruptTurn: async (taskID) => {
      await writeTaskControl(options.tasks, { taskID, control: 'interrupt' });
    },
    writeStrandedReport: (tx, call) => writeStrandedReport(tx, options, call),
    closeTask: async (tx, taskID) => {
      await writeTaskControlInTransaction(tx, options.tasks, { taskID, control: 'close' });
    },
    ringPush: options.ring === null ? null : buildRingPush(options.ring),
    probeQuietHours: async (nowMs) =>
      (await readQuietEndMs(
        { quietHours: options.quietHours, readZone: options.readZone },
        nowMs,
      )) !== null,
    runtime: buildCallRuntime(),
    sessions: new Map(),
    openings: new Set(),
  };
}

// The states in which a task takes no more steps until someone acts on it, so a closing marker
// would wait unread.
const strandedStates: ReadonlySet<TaskState> = new Set(['failed', 'stopped', 'done', 'closed']);

// A call whose task can run no closing turn gets its report here, with no summary, once: in the
// transaction that ends the call, or from the sweep when the task stopped after the call ended.
async function writeStrandedReport(
  tx: WriteTransaction,
  options: ServerCallsOptions,
  call: Pick<Call, 'callID' | 'taskID'>,
): Promise<boolean> {
  const task = await tx
    .$extendTables<TasksTables>()
    .selectFrom('tasks')
    .select('state')
    .where('task_id', '=', call.taskID)
    .executeTakeFirst();

  if (task === undefined || !strandedStates.has(task.state)) {
    return false;
  }

  const earlier = await tx
    .$extendTables<TasksTables>()
    .selectFrom('task_messages')
    .select('message_id')
    .where('from_task', '=', call.taskID)
    .where('kind', '=', 'report')
    .executeTakeFirst();

  if (earlier !== undefined) {
    return false;
  }

  const sent = await writeTaskMessageInTransaction(
    tx,
    options.tasks,
    {
      from: call.taskID,
      to: conversationTaskID,
      kind: 'report',
      body: renderNoSummaryReport(call.callID, call.taskID),
      replyTo: null,
      onBehalfOf: [],
      wake: true,
    },
    { messaging: options.messaging, senderHop: 0, stepKey: `${call.taskID}:end` },
  );

  return sent.status === 'sent';
}

// A ring counts the stored push subscriptions as its devices, and its notice links to the answer
// screen of the call.
function buildRingPush(ring: NonNullable<ServerCallsOptions['ring']>): RingPush {
  return {
    countDevices: async (tx) => {
      const subscriptions = await readPushSubscriptions(tx);

      return subscriptions.length;
    },
    send: (sent) =>
      sendRingNotice(ring.send, {
        link: new URL(`/call?ring=${sent.callID}`, ring.clientURL).href,
        readTimeToLiveSeconds: sent.readTimeToLiveSeconds,
      }),
  };
}
