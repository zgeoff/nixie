import { collectCauseThreads } from '@heynixie/agent';
import { done, field, refuse } from '@heynixie/kernel';
import type { JsonObject, Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../constants.ts';
import { startTaskInput } from '../inputs/start-task-input.ts';
import type { StartTaskInput } from '../inputs/start-task-input.ts';
import { writeRunOpen } from '../jobs/write-run-open.ts';
import { pickStartLimits } from '../limits/pick-start-limits.ts';
import { readConversationHop } from '../messages/read-conversation-hop.ts';
import type { MessagePorts } from '../messages/write-task-message.ts';
import { readLimitSettings } from '../settings/read-limit-settings.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import type { TaskRuns } from '../thread/create-task-runs.ts';
import { toSubjectID } from '../to-subject-id.ts';
import type { TaskModel, TaskStartedClear, TaskTool, TasksOptions, TasksScope } from '../types.ts';
import { pickTaskTools } from './pick-task-tools.ts';

const startTaskOutput = z.object({
  kind: z.literal('started'),
  taskID: field.id('tasks.task'),
  tools: z.array(z.string()),
  isRepeat: z.boolean(),
});

const toolNames = z.array(z.string());
const meterName = z.enum(['turns', 'dollars']);

export const startRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unknown-tools'), unknown: toolNames, available: toolNames }),
  z.object({ kind: z.literal('hop-limit'), hopLimit: z.int() }),
  z.object({ kind: z.literal('over-limit'), limit: meterName, max: z.number() }),
  z.object({ kind: z.literal('unpriced') }),
]);

export interface StartPorts extends Pick<MessagePorts, 'hopLimit' | 'readLastOwnerMessageAtMs'> {
  readonly runs: TaskRuns | null;
  readonly taskTools: readonly TaskTool[];
  readonly hasPrices: TasksOptions['hasPrices'];
}

// A repeat of a running task's name and brief returns that task, so asking twice starts the work
// once. A report always reaches the main thread, so a start whose report would pass the hop limit
// waits for the owner.
export function buildStartTask(
  ports: StartPorts,
): Operation<
  TasksScope,
  StartTaskInput,
  z.infer<typeof startTaskOutput>,
  z.infer<typeof startRefusal>
> {
  const available = ports.taskTools.map((tool) => tool.name);

  return {
    description:
      'Starts a task that works on its own from your brief, and returns its ID. Its final ' +
      'answer comes back to you as a report from the task, after this turn; a task that ' +
      'finishes with nothing to say sends none. Use it for work that needs its own context ' +
      'or can run in the background, such as research. The task speaks as you, and gets only ' +
      'the tools you name, from those a task may hold. Starting the same name and brief while ' +
      'that task runs returns the running task. To see tasks, use tasks_list.',
    toolName: 'tasks_start',
    input: startTaskInput,
    content: ['name', 'brief'],
    output: startTaskOutput,
    refusal: startRefusal,
    impact: () => CHANGES_TASKS,
    describe: (input) => ({
      sentence: 'Start a task',
      fields: [
        { label: 'Name', value: input.name, edit: { path: ['name'], kind: 'text' } },
        { label: 'Brief', value: input.brief, edit: { path: ['brief'], kind: 'text' } },
        { label: 'Tools', value: (input.tools ?? available).join(', ') },
      ],
    }),
    apply: async (tx, input) => {
      const picked = pickTaskTools(input.tools, available);

      if (picked.kind === 'unknown-tools') {
        return refuse({ kind: 'unknown-tools', unknown: [...picked.unknown], available });
      }

      const nameDigest = tx.fingerprint(input.name);
      const briefDigest = tx.fingerprint(input.brief);

      const running = await tx.db
        .selectFrom('tasks_items')
        .select(['task_id', 'tools'])
        .where('name_digest', '=', nameDigest)
        .where('brief_digest', '=', briefDigest)
        .where('state', '=', 'running')
        .where('job_id', 'is', null)
        .executeTakeFirst();

      if (running !== undefined) {
        return done({
          kind: 'started',
          taskID: toSubjectID(running.task_id, 'tasks.task'),
          tools: [...parseToolsColumn(running.tools)],
          isRepeat: true,
        } as const);
      }

      const isPriced = await ports.hasPrices(tx.wired, input.model ?? null);
      const settings = await readLimitSettings(tx);

      const limits = pickStartLimits(input.limits, { ...settings, isPriced });

      if (limits.kind !== 'limits') {
        return refuse(limits);
      }

      const ownerAtMs = await ports.readLastOwnerMessageAtMs(tx.wired);
      const conversation = await readConversationHop(tx, ownerAtMs);

      const hop = conversation.hop + 1;

      if (hop + 1 > ports.hopLimit) {
        return refuse({ kind: 'hop-limit', hopLimit: ports.hopLimit } as const);
      }

      const task = tx.newSubject(TASK_SUBJECT_TYPE);

      const clear: TaskStartedClear = {
        nameDigest,
        briefDigest,
        tools: picked.tools,
        reach: pickReach(ports.taskTools, picked.tools),
        hop,
        starterThread: collectCauseThreads(tx.action.cause)[0] ?? null,
        limits: limits.limits,
        ...(input.model === undefined ? {} : { model: input.model }),
        ...(input.memory === undefined ? {} : { memory: input.memory }),
      };

      await tx.append({
        kind: 'tasks.started',
        subject: task,
        clear: toStartedJSON(clear),
        payload: { name: input.name, brief: input.brief },
      });

      await writeRunOpen(tx, { taskID: task.id, jobID: null }, ports.runs);

      return done({
        kind: 'started',
        taskID: task.id,
        tools: [...picked.tools],
        isRepeat: false,
      } as const);
    },
  };
}

function toStartedJSON(clear: TaskStartedClear): JsonObject {
  const { model, ...rest } = clear;

  return {
    ...rest,
    tools: [...clear.tools],
    reach: [...clear.reach],
    limits: { ...clear.limits },
    ...(model === undefined ? {} : { model: toModelJSON(model) }),
  };
}

function toModelJSON(model: TaskModel): JsonObject {
  const { effort, ...named } = model;

  return effort === undefined ? named : { ...named, effort };
}

// The operations the named tools reach.
export function pickReach(taskTools: readonly TaskTool[], names: readonly string[]): string[] {
  return taskTools.filter((tool) => names.includes(tool.name)).map((tool) => tool.operation);
}
