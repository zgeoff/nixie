import type { JSONObject } from '@heynixie/log/records';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { recallPageLimitBytes } from '@heynixie/wire/text';
import { z } from 'zod';
import type { TaskMessaging, TasksContext } from '../types';
import { clipBrief } from '../utils/clip-brief';
import type { ListedTaskState } from './pick-listed-task-state';
import { pickListedTaskState } from './pick-listed-task-state';
import { readListedNextRun } from './read-listed-next-run';
import type { ListedRunnerView } from './read-listed-runner-fields';
import { readListedRunnerFields } from './read-listed-runner-fields';
import { readTaskDirectory } from './read-task-directory';
import type { ListedTask } from './read-task-list';
import { readTaskList } from './read-task-list';

const listArguments = z.object({
  state: z.enum(['active', 'waiting', 'done', 'all']).optional(),
  limit: z.int().min(1).max(200).optional(),
  cursor: z.string().optional(),
  taskID: z.string().optional(),
  runner: z.string().optional(),
});

type TaskListFilter = NonNullable<z.infer<typeof listArguments>['state']>;

const listedStates: Readonly<Record<TaskListFilter, readonly ListedTaskState[]>> = {
  active: ['ready', 'running'],
  waiting: ['waiting', 'idle', 'asleep', 'paused', 'stopped'],
  done: ['finished', 'done', 'failed', 'closed'],
  all: [
    'ready',
    'running',
    'waiting',
    'idle',
    'asleep',
    'paused',
    'stopped',
    'finished',
    'done',
    'failed',
    'closed',
  ],
};

const tasksSchema = z.array(
  z.strictObject({
    id: z.string(),
    name: z.string(),
    state: z.string(),
    model: z.string().nullable().describe('the model the task runs on; null for the usual one'),
    brief: z.string(),
    isBriefClipped: z
      .boolean()
      .describe('the brief runs on past what is shown; taskID gives it whole'),
    lastActivityAt: z.string().describe('in UTC'),
    wakeable: z.boolean().describe('whether a message wakes the task'),
    nextRunAt: z
      .string()
      .exactOptional()
      .describe('the next scheduled run, in UTC; only on an asleep task with a schedule'),
    waitingOn: z.string().exactOptional().describe('the task this one waits on'),
    runner: z.string().describe('the key of the runner that runs the task'),
    limits: z
      .null()
      .exactOptional()
      .describe('null on a task whose runner sets no turn or dollar limit'),
    session: z.looseObject({}).exactOptional().describe('a coding task: the state of its session'),
  }),
);

const outputSchema = z.strictObject({
  tasks: tasksSchema,
  nextCursor: z
    .string()
    .exactOptional()
    .describe('pass as cursor for the next page; absent on the last page'),
});

export function buildTasksListTool(
  context: Pick<
    TasksContext,
    'log' | 'readDefinitionNextFire' | 'readDefinitionVersion' | 'runners'
  >,
  messaging: Pick<TaskMessaging, 'directory'>,
): ToolDefinition {
  return defineTool({
    name: 'task.list',
    description:
      'Lists the other tasks you can message, the most recently active first, each with its ' +
      'ID, name, state, model, the first line of its brief, its last activity, the task it ' +
      'waits on, and whether a message wakes it. Use it before you start a task, to find ' +
      'one that already covers the work, or to see how your tasks are doing. A task is ' +
      'waiting while it waits on a reply, idle while it waits for a message, asleep until ' +
      'its next run at nextRunAt, and finished once it reported. A disposable task closes ' +
      'once it reports, and a kept one stays finished until you close it with task.close. ' +
      'When nextCursor is present, more tasks are left. A task that changes between pages ' +
      'moves to the top, so start again with no cursor for a fresh view.',
    input: z.strictObject({
      state: z
        .enum(['active', 'waiting', 'done', 'all'])
        .exactOptional()
        .describe(
          'active for tasks at work, waiting for waiting, idle, asleep, paused and stopped ' +
            'tasks, done for finished, failed and closed ones, or all. Leave it out for all.',
        ),
      limit: z
        .int()
        .min(1)
        .max(200)
        .exactOptional()
        .describe(
          'The most tasks to return, from 1 to 200. Leave it out to fill the page, which ' +
            'ends at the output limit.',
        ),
      cursor: z
        .string()
        .exactOptional()
        .describe(
          "The page before's nextCursor, to read the page after it. Leave it out for the first page.",
        ),
      taskID: z
        .string()
        .exactOptional()
        .describe(
          'One task to show with its whole brief, such as t6m2k9p4xa, whatever the other ' +
            'fields say. Leave it out to list tasks.',
        ),
      runner: z
        .string()
        .exactOptional()
        .describe(
          'Only the tasks one runner runs, such as atc for coding tasks. Leave it out for every runner.',
        ),
    }),
    output: outputSchema,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: { tasks: 'owner_data', nextCursor: 'owner_data' },
    },
    execution: 'direct',
    run: async (call, tool) => {
      const input = call.input;

      const directory = await readTaskDirectory(context, messaging);

      if (input.taskID !== undefined) {
        const [task] = await readTaskList(context, directory, {
          callerID: tool.run.thread,
          taskIDs: [input.taskID],
        });

        if (task === undefined) {
          return {
            status: 'error',
            message: `no task you can list has the ID ${input.taskID}; call task.list with no taskID to see the IDs`,
          };
        }

        const state = pickListedTaskState(task);

        const nextRunAt = await readListedNextRun(context, task, state);
        const views = await readListedRunnerFields(context, [task.id]);

        return {
          status: 'ok',
          result: {
            tasks: [
              toTaskJSON(task, state, nextRunAt, {
                brief: task.brief,
                isBriefClipped: false,
                runnerView: views.get(task.id),
              }),
            ],
          },
        };
      }

      const after = input.cursor === undefined ? null : parseCursor(input.cursor);

      if (input.cursor !== undefined && after === null) {
        return {
          status: 'error',
          message: 'that cursor is not one task.list gave; call task.list again with no cursor',
        };
      }

      const tasks = await readTaskList(context, directory, {
        callerID: tool.run.thread,
      });

      const states = listedStates[input.state ?? 'all'];

      const inStates = tasks
        .filter((task) => after === null || isAfterCursor(task, after))
        .map((task) => ({ task, state: pickListedTaskState(task) }))
        .filter((entry) => states.includes(entry.state));

      const views = await readListedRunnerFields(
        context,
        inStates.map((entry) => entry.task.id),
      );

      const candidates = inStates.filter(
        (entry) => input.runner === undefined || views.get(entry.task.id)?.runner === input.runner,
      );

      const page = await fillPage(context, views, candidates, input.limit ?? candidates.length);

      const last = page.entries.at(-1);

      return {
        status: 'ok',
        result: {
          tasks: page.entries.map((entry) => entry.json),
          ...(page.hasMore && last !== undefined ? { nextCursor: buildCursor(last.task) } : {}),
        },
      };
    },
  });
}

interface BriefView {
  readonly brief: string;
  readonly isBriefClipped: boolean;
}

function toTaskJSON(
  task: ListedTask,
  state: ListedTaskState,
  nextRunAt: string | null,
  view: BriefView & { readonly runnerView: ListedRunnerView | undefined },
): JSONObject {
  return {
    id: task.id,
    name: task.name,
    state,
    model: task.model,
    brief: view.brief,
    isBriefClipped: view.isBriefClipped,
    lastActivityAt: task.lastActivityAt.toISOString(),
    wakeable: task.wakeable,
    ...(nextRunAt === null ? {} : { nextRunAt }),
    ...(task.waitingOn === undefined ? {} : { waitingOn: task.waitingOn }),
    runner: view.runnerView?.runner ?? '',
    ...view.runnerView?.fields,
  };
}

interface ListCursor {
  readonly sequence: number;
  readonly taskID: string;
}

function parseCursor(cursor: string): ListCursor | null {
  try {
    const parsed = z
      .tuple([z.int(), z.string()])
      .parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));

    return { sequence: parsed[0], taskID: parsed[1] };
  } catch {
    return null;
  }
}

// the list order is the updated sequence descending, then the task ID descending
function isAfterCursor(task: ListedTask, cursor: ListCursor): boolean {
  return (
    task.updatedSequence < cursor.sequence ||
    (task.updatedSequence === cursor.sequence && task.id < cursor.taskID)
  );
}

interface Candidate {
  readonly task: ListedTask;
  readonly state: ListedTaskState;
}

interface PageEntry {
  readonly task: ListedTask;
  readonly json: JSONObject;
}

// the room that the keys of the result and a cursor take
const envelopeBytes = 200;

// A page fills to the byte budget of a recall page, so it stays inside the tool output limit.
const listPageBudgetBytes = recallPageLimitBytes;

// Fills a page in list order until the next entry would pass the byte budget or the cap. A page
// always holds one entry, and reads the next run of the entries it shows only.
async function fillPage(
  context: Pick<TasksContext, 'log' | 'readDefinitionNextFire'>,
  views: ReadonlyMap<string, ListedRunnerView>,
  candidates: readonly Candidate[],
  cap: number,
): Promise<{ readonly entries: readonly PageEntry[]; readonly hasMore: boolean }> {
  const entries: PageEntry[] = [];
  let bytes = envelopeBytes;

  for (const candidate of candidates) {
    if (entries.length >= cap) {
      break;
    }

    const nextRunAt = await readListedNextRun(context, candidate.task, candidate.state);

    const clipped = clipBrief(candidate.task.brief);

    const json = toTaskJSON(candidate.task, candidate.state, nextRunAt, {
      brief: clipped.text,
      isBriefClipped: clipped.isClipped,
      runnerView: views.get(candidate.task.id),
    });

    const size = Buffer.byteLength(JSON.stringify(json)) + 1;

    if (entries.length > 0 && bytes + size > listPageBudgetBytes) {
      break;
    }

    entries.push({ task: candidate.task, json });

    bytes += size;
  }

  return { entries, hasMore: entries.length < candidates.length };
}

function buildCursor(task: ListedTask): string {
  return Buffer.from(JSON.stringify([task.updatedSequence, task.id])).toString('base64url');
}
