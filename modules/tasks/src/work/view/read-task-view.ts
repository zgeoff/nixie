import type { ReadTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { pickEventWords } from '../../state/pick-event-words.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { pickGivenChoice } from '../choice/pick-given-choice.ts';
import { pickGivenTools } from '../choice/pick-given-tools.ts';
import { pickGoneActions } from '../choice/pick-gone-actions.ts';
import { pickTaskStatus } from '../operations/pick-task-status.ts';
import { renderTaskProblem } from '../operations/render-task-problem.ts';
import { readTaskTools } from '../read-task-tools.ts';
import { parseDefinitionWords } from '../state/parse-definition-words.ts';
import { parseDefinition } from '../state/parse-definition.ts';
import { parseEndingPayload } from '../state/parse-ending-payload.ts';
import { parseRepliedPayload } from '../state/parse-replied-payload.ts';
import { probeAtWork } from '../state/probe-at-work.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readWhenText } from '../triggers/read-when-text.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { cutToLine } from './cut-to-line.ts';
import { probeWorking } from './probe-working.ts';
import { readNamedView } from './read-named-view.ts';
import { readWaitedForBy } from './read-waited-for-by.ts';
import { readWaitsFor } from './read-waits-for.ts';
import type { TaskView } from './task-view.ts';
import { toStartedByView } from './to-started-by-view.ts';
import { toUsedView } from './to-used-view.ts';

// One task as a list or a read of it shows it. openActions says how many actions of each task haven't
// ended, by the task's ID.
export async function readTaskView(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  openActions: ReadonlyMap<string, number>,
): Promise<TaskView> {
  const taskID = task.task_id;
  const replyID = task.reply_event_id;
  const endingID = task.state === 'ended' ? task.ending_event_id : null;

  const payloads = await tx.readPayloads([
    task.definition_event_id,
    ...(replyID === null ? [] : [replyID]),
    ...(endingID === null ? [] : [endingID]),
  ]);

  const words = pickEventWords(payloads.get(task.definition_event_id), parseDefinitionWords);

  const reply =
    replyID === null ? null : pickEventWords(payloads.get(replyID), parseRepliedPayload);

  const ending =
    endingID === null ? null : pickEventWords(payloads.get(endingID), parseEndingPayload);

  const tools = readTaskTools(parts);

  const runs = await readOpenRuns(tx, taskID);

  const run = runs[0] ?? null;

  const isAtWork = await probeAtWork(tx, parts, runs);
  const isWorking = await probeWorking(tx, parts, run);

  const turn = run === null ? null : await parts.work.readTurnState(tx.wired, run.thread_id);
  const isAsking = turn === 'asking' || turn === 'summing-up';

  const definition =
    run !== null && task.is_ongoing === 0 ? parseDefinition(run.definition) : task.definition;

  const model = task.state === 'open' && !isAsking ? definition.model : null;
  const models = model === null ? [] : await parts.options.listModels(tx.wired);
  const missingModel = models.some((one) => one.name === model) ? null : model;

  const wait = await parts.waits.read(tx.wired, taskID);
  const state = await tx.readCauseState([{ type: TASK_SUBJECT_TYPE, id: taskID }]);

  const choice = pickGivenChoice(task.definition, parts.options.settingTools);

  return {
    taskID: toSubjectID(taskID, TASK_SUBJECT_TYPE),
    name: words?.name ?? null,
    about: words === null ? null : cutToLine(words.brief).text,
    isOngoing: task.is_ongoing === 1,
    state: pickTaskStatus(task.state, {
      isPaused: state.held?.scope === 'cause',
      isRunning: isAtWork && isWorking && missingModel === null,
    }),
    isAsking,
    isPausedByNixie: task.state === 'open' && state.held?.scope === 'all',
    tools: pickGivenTools(tools, choice).map((tool) => tool.name),
    startsOn: wait?.on ?? null,
    startsWhen:
      wait === null
        ? null
        : await readWhenText(tx, parts, words?.when ?? { on: wait.on, match: wait.match }),
    nextAtMs: wait?.nextAtMs ?? null,
    triggerID: wait === null ? null : toSubjectID(wait.waitID, 'threads.wait'),
    report: (endingID === null ? reply?.text : ending?.reason) ?? null,
    problem: renderTaskProblem({
      missingModel,
      isInterrupted: runs.length > 0 && !isAtWork,
      isUnheard: runs.some((one) => one.has_unheard === 1),

      // An ended task takes no message and no new time, so a missed start is no problem of it.
      waitBreak: task.state !== 'open' && task.wait_break === 'held' ? null : task.wait_break,
      gone: pickGoneActions(task.definition.actions, tools),
    }),
    run: run === null ? null : toOpenRunView(run),
    waitsFor: task.state === 'open' ? await readWaitsFor(tx, parts, task, run) : [],
    waitedForBy: await readWaitedForBy(tx, task),
    startedBy: task.started_by === null ? null : await readNamedView(tx, task.started_by),
    openActions: openActions.get(taskID) ?? 0,
    lastActiveAtMs: await readLastActiveAtMs(tx, task),
    createdAtMs: task.created_at_ms,
    endedAtMs: task.ended_at_ms,
  };
}

function toOpenRunView(run: TaskRunRow): NonNullable<TaskView['run']> {
  return {
    runID: toSubjectID(run.run_id, RUN_SUBJECT_TYPE),
    threadID: run.thread_id,
    openedAtMs: run.opened_at_ms,
    startedBy: toStartedByView(run),
    used: toUsedView(run),
  };
}

async function readLastActiveAtMs(tx: ReadTx<TasksScope>, task: TaskItem): Promise<number> {
  const last = await tx.db
    .selectFrom('tasks_runs')
    .select((eb) => eb.fn.max('last_active_at_ms').as('at_ms'))
    .where('task_id', '=', task.task_id)
    .executeTakeFirst();

  return last?.at_ms ?? task.created_at_ms;
}
