import { toThreadRef } from '@heynixie/agent';
import type {
  ReplyItem,
  RequestEnded,
  RequestVerdict,
  Thread,
  ThreadRead,
  TurnEnded,
} from '@heynixie/agent';
import type { SubjectRef, UntypedCapability, WiredPort, WiredReadPort } from '@heynixie/kernel';
import {
  JOB_SUBJECT_TYPE,
  RUN_SUBJECT_TYPE,
  TASK_MESSAGE_OPERATION,
  TASK_SUBJECT_TYPE,
  TASK_WITHDRAW_OPERATION,
} from '../constants.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { MakeCapability, RenderTaskSystem } from '../types.ts';
import type { LiveTurns } from './build-live-turns.ts';
import type { RunnableTask } from './read-runnable-tasks.ts';
import { renderTaskFailure } from './render-task-failure.ts';
import type { TurnRun } from './types.ts';

export interface InboxRead {
  readonly read: ThreadRead;

  // The run the messages belong to, or null when the task no longer runs.
  readonly runEventID: string | null;
}

export interface ReadMark {
  readonly runEventID: string;
  readonly messageID: string;
}

export interface TaskThreadPorts {
  readonly system?: RenderTaskSystem | undefined;
  readonly makeCapability: MakeCapability;
  readonly renderOutsideText: (text: string) => string;

  // A job may hold a grant this deployment can't run now, so its run reaches only these.
  readonly availableOperations: ReadonlySet<string>;

  readonly readInbox: WiredReadPort<
    [taskID: string, afterMessageID: string | null, limit: number],
    InboxRead
  >;
  readonly reply: WiredPort<[run: TurnRun, item: ReplyItem], void>;
  readonly endTurn: WiredPort<[run: TurnRun, end: TurnEnded], void>;
  readonly meter: WiredPort<[run: TurnRun, end: RequestEnded], RequestVerdict>;
  readonly turns: LiveTurns;

  // How far each task's live run has read. The loop lists threads again on every round of its work,
  // so a turn can read on one thread object and end on another.
  readonly readMarks: Map<string, ReadMark>;
}

// A task's thread acts through a capability that reaches only the operations its start named, and
// the task's own message and withdraw. Its cause names the thread, the task, the run and any job, so a rule
// that allowed one job allows its runs and no other job's, and a stop of the run revokes it alone.
export function buildTaskThread(ports: TaskThreadPorts, task: RunnableTask): Thread {
  const threadID = toThreadID(task.taskID);

  const cause: SubjectRef[] = [
    toThreadRef(threadID),
    { type: TASK_SUBJECT_TYPE, id: task.taskID },
    { type: RUN_SUBJECT_TYPE, id: task.runID },
    ...(task.jobID === null ? [] : [{ type: JOB_SUBJECT_TYPE, id: task.jobID }]),
  ];

  const capability: UntypedCapability = ports.makeCapability(
    [
      ...task.reach.filter((operation) => ports.availableOperations.has(operation)),
      TASK_MESSAGE_OPERATION,
      TASK_WITHDRAW_OPERATION,
    ],
    cause,
    { type: RUN_SUBJECT_TYPE, id: task.runID },
  );

  const mark = ports.readMarks.get(task.taskID);

  let run: TurnRun = {
    taskID: task.taskID,
    runEventID: task.runEventID,
    runID: task.runID,
    readMessageID: mark?.runEventID === task.runEventID ? mark.messageID : null,
  };

  return {
    ...(ports.system === undefined
      ? {}
      : {
          system: ports.system({
            name: task.name,
            brief: task.brief,
            restsBetweenRuns: task.jobID !== null,
          }),
        }),
    threadID,
    scopeID: task.runID,
    capability,
    receiptType: TASK_SUBJECT_TYPE,
    read: async (wired, afterMessageID, limit) => {
      const inbox = await ports.readInbox(wired, task.taskID, afterMessageID, limit);

      const newest = inbox.read.kind === 'messages' ? inbox.read.messages.at(-1) : undefined;

      // The loop keeps how far it read, and names it on each read, so a restart loses no read mark.
      const readThrough = newest?.messageID ?? afterMessageID;

      if (readThrough !== null && inbox.runEventID !== null) {
        run = { ...run, runEventID: inbox.runEventID, readMessageID: readThrough };

        ports.readMarks.set(task.taskID, { runEventID: inbox.runEventID, messageID: readThrough });
        ports.turns.add(task.taskID);
      }

      return inbox.read;
    },
    deliver: async (tx, item) => {
      await ports.reply(tx, run, item);

      return { kind: 'accepted', receipt: task.taskID };
    },
    renderFailure: (failure) => renderTaskFailure(failure, ports.renderOutsideText),
    turnEnded: (tx, end) => ports.endTurn(tx, run, end),
    requestEnded: (tx, end) => ports.meter(tx, run, end),
  };
}
