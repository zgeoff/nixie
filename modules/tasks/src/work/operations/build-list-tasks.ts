import { done, field } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { pickEventWords } from '../../state/pick-event-words.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { parseActions } from '../choice/parse-actions.ts';
import { parseChoice } from '../choice/parse-choice.ts';
import { pickGivenTools } from '../choice/pick-given-tools.ts';
import { pickGoneActions } from '../choice/pick-gone-actions.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { parseCreatedPayload } from '../state/parse-created-payload.ts';
import { parseEndingPayload } from '../state/parse-ending-payload.ts';
import { parseRepliedPayload } from '../state/parse-replied-payload.ts';
import { probeAtWork } from '../state/probe-at-work.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import type { TaskParts } from '../types.ts';
import { pickTaskStatus, taskStatus } from './pick-task-status.ts';
import { renderTaskProblem } from './render-task-problem.ts';

const listTasksInput = z.strictObject({
  include: z
    .enum(['open', 'all'], { error: 'set include to open or all, or leave it out' })
    .exactOptional()
    .describe(
      'open (the default) for the tasks that have not ended, or all to add those that have.',
    ),
});

const taskView = z.object({
  taskID: field.id('tasks.task'),
  name: z.string().nullable(),
  isOngoing: z.boolean(),
  state: taskStatus,
  tools: z.array(z.string()),

  // The trigger that starts it, or null for none, and when that comes next, where nixie knows.
  startsOn: z.string().nullable(),
  nextAtMs: field.time().nullable(),

  // The trigger behind startsOn, whose next time can be skipped or moved.
  triggerID: field.id('threads.wait').nullable(),

  // What its last run reported, or why it ended itself.
  // It can repeat what the task read outside, so a surface marks it.
  report: field.outsideText().nullable(),

  // What keeps it from working, or null.
  problem: z.string().nullable(),
  createdAtMs: field.time(),
  endedAtMs: field.time().nullable(),
});

const listTasksOutput = z.object({ tasks: z.array(taskView) });

export function buildListTasks(
  parts: TaskParts,
): Operation<TasksScope, z.infer<typeof listTasksInput>, z.infer<typeof listTasksOutput>> {
  return {
    description:
      'Lists your tasks, each with its ID, name, state, tools, what starts it, when that comes next and its last report. Use it to find a task that already covers some work, to see how your tasks are doing, or to read a report again. To send a task a message, use tasks_message. problem says what keeps a task from working. For a task that ended itself, the report is the reason it gave.',
    toolName: 'tasks_list',
    input: listTasksInput,
    content: [],
    output: listTasksOutput,
    impact: () => READS_TASKS,
    describe: (input) => ({
      sentence: input.include === 'all' ? 'List every task' : 'List the tasks that have not ended',
      fields: [],
    }),
    apply: async (tx, input) => {
      const query = tx.db
        .selectFrom('tasks_tasks')
        .selectAll()
        .orderBy('created_at_ms')
        .orderBy('task_id');

      const rows = await (
        input.include === 'all' ? query : query.where('state', '=', 'open')
      ).execute();

      const ownerName = parts.options.isOwner(tx.action.actor) ? null : parts.options.ownerName;
      const views = [];

      for (const row of rows) {
        const view = await readTaskView(tx, parts, row, ownerName);

        views.push(view);
      }

      return done({ tasks: views });
    },
  };
}

async function readTaskView(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  task: TaskItemRow,
  ownerName: string | null,
): Promise<z.infer<typeof taskView>> {
  const taskID = task.task_id;
  const replyID = task.reply_event_id;
  const endingID = task.state === 'ended' ? task.ending_event_id : null;

  const payloads = await tx.readPayloads([
    task.created_event_id,
    ...(replyID === null ? [] : [replyID]),
    ...(endingID === null ? [] : [endingID]),
  ]);

  const tools = readTaskTools(parts);
  const gone = pickGoneActions(parseChoice(task.actions), tools);

  const runs = await readOpenRuns(tx, taskID);
  const isAtWork = await probeAtWork(tx, parts, runs);
  const wait = await parts.waits.read(tx.wired, taskID);
  const state = await tx.readCauseState([{ type: TASK_SUBJECT_TYPE, id: taskID }]);

  const meter = runs.find((run) => run.limit_meter !== null)?.limit_meter ?? null;
  const created = pickEventWords(payloads.get(task.created_event_id), parseCreatedPayload);

  const reply =
    replyID === null ? null : pickEventWords(payloads.get(replyID), parseRepliedPayload);

  const ending =
    endingID === null ? null : pickEventWords(payloads.get(endingID), parseEndingPayload);

  return {
    taskID: toSubjectID(taskID, TASK_SUBJECT_TYPE),
    name: created?.name ?? null,
    isOngoing: task.is_ongoing === 1,
    state: pickTaskStatus(task.state, {
      isPaused: state.held?.scope === 'cause',
      isAtLimit: meter !== null,
      isRunning: isAtWork,
    }),
    tools: pickGivenTools(tools, parseActions(task.actions)).map((tool) => tool.name),
    startsOn: wait?.on ?? null,
    nextAtMs: wait?.nextAtMs ?? null,
    triggerID: wait === null ? null : toSubjectID(wait.waitID, 'threads.wait'),
    report: (endingID === null ? reply?.text : ending?.reason) ?? null,
    problem: renderTaskProblem({
      meter,
      isInterrupted: runs.length > 0 && !isAtWork,

      // An ended task takes no message and no new time, so a missed start is no problem of it.
      waitBreak: task.state !== 'open' && task.wait_break === 'held' ? null : task.wait_break,
      gone,
      ownerName,
    }),
    createdAtMs: task.created_at_ms,
    endedAtMs: task.ended_at_ms,
  };
}
