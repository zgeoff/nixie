import { done } from '@heynixie/kernel';
import type { Operation, Question, ReadTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE, findAskingThread } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { READS_TASKS, TASK_SUBJECT_TYPE } from '../constants.ts';
import { pickEventWords } from '../state/pick-event-words.ts';
import type { TasksScope } from '../types.ts';
import { findTaskID } from '../work/state/find-task-id.ts';
import { parseDefinitionWords } from '../work/state/parse-definition-words.ts';

const DESCRIPTION = [
  "Lists the proposals that wait for {{ owner.name }}'s review, yours and those of the tasks you started, each with its ID, the tool it would run, the task that made it, when it lapses, whether {{ owner.name }} has seen it and the line its card shows.",
  'Use it before you propose something, so you never propose what already waits, and to find one to take back with proposals_withdraw.',
  'Only {{ owner.name }} approves or declines a proposal.',
].join(' ');

const listQuestionsInput = z.strictObject({
  by: z
    .enum(['me', 'tasks'])
    .exactOptional()
    .describe(
      'me for your own proposals, or tasks for those of the tasks you started. Leave it out for both.',
    ),
  tool: z
    .string()
    .exactOptional()
    .describe(
      'Only proposals to run one tool, by its name, such as rules_change. Leave it out for every tool.',
    ),
});

const pendingQuestion = z.object({
  shortID: z.string(),
  tool: z.string().describe('the tool that runs once {{ owner.name }} approves'),
  task: z.string().nullable().describe('the proposing task; null for yours'),
  state: z.enum(['pending', 'deferred']),
  lapsesAt: z.string().nullable(),
  seen: z
    .string()
    .describe('seen <time> once {{ owner.name }} had the card on screen, else not seen yet'),
  sentence: z.string().describe('the one line {{ owner.name }} reads on the card'),
});

const listQuestionsOutput = z.object({ proposals: z.array(pendingQuestion) });

type ListQuestionsInput = z.infer<typeof listQuestionsInput>;

export interface StartedTask {
  readonly taskID: string;
  readonly eventID: string;
}

export interface ListQuestionsOptions {
  // The name of the tool that runs an operation, or the operation itself when no tool does.
  readonly toToolName: (operation: string) => string;

  // The tasks a thread started, the oldest first, each with the event that holds its name.
  readonly readStarted: (
    tx: ReadTx<TasksScope>,
    threadID: string,
  ) => Promise<readonly StartedTask[]>;
}

// The questions that wait on the caller's own thread, and on each task that thread started. Only
// tasks knows which tasks those are, so the kernel learns nothing of them.
export function buildListQuestions(
  options: ListQuestionsOptions,
): Operation<TasksScope, ListQuestionsInput, z.infer<typeof listQuestionsOutput>> {
  return {
    description: DESCRIPTION,
    toolName: 'proposals_list',
    input: listQuestionsInput,
    output: listQuestionsOutput,
    impact: () => READS_TASKS,
    describe: () => ({
      sentence: 'List the questions that wait for an answer',
      fields: [],
    }),
    apply: async (tx, input) => {
      const listed = await readListedQuestions(
        tx,
        options,
        input,
        findAskingThread(tx.action.cause),
      );

      const proposals = listed
        .map((entry) =>
          buildPendingQuestion(entry, options.toToolName(entry.question.operation), tx.nowMs),
        )
        .filter((proposal) => input.tool === undefined || proposal.tool === input.tool);

      return done({ proposals });
    },
  };
}

type OpenQuestion = Question & { readonly seenAtMs: number | null };

interface ListedQuestion {
  readonly question: OpenQuestion;

  // the name of the task that asked, or null for the caller's own
  readonly task: string | null;
}

async function readListedQuestions(
  tx: ReadTx<TasksScope>,
  options: ListQuestionsOptions,
  input: ListQuestionsInput,
  threadID: string | null,
): Promise<readonly ListedQuestion[]> {
  if (threadID === null) {
    return [];
  }

  const isOwnListed = input.by !== 'tasks';
  const isTasksListed = input.by !== 'me';

  const own = isOwnListed
    ? await tx.readOpenQuestions({ type: THREAD_SUBJECT_TYPE, id: threadID })
    : [];

  const ofTasks = isTasksListed ? await readTaskQuestions(tx, options, threadID) : [];
  const listed = [...own.map((question) => ({ question, task: null })), ...ofTasks];

  return listed.toSorted((left, right) => left.question.raisedAtMs - right.question.raisedAtMs);
}

async function readTaskQuestions(
  tx: ReadTx<TasksScope>,
  options: ListQuestionsOptions,
  threadID: string,
): Promise<readonly ListedQuestion[]> {
  const started = await options.readStarted(tx, threadID);

  const listed: ListedQuestion[] = [];

  for (const one of started) {
    const about = await tx.readOpenQuestions({ type: TASK_SUBJECT_TYPE, id: one.taskID });

    // A task that another one started has its own entry.
    const questions = about.filter((question) => findTaskID(question.cause) === one.taskID);

    if (questions.length === 0) {
      continue;
    }

    const opened = await tx.readPayload(one.eventID);

    const task = pickEventWords(opened, parseDefinitionWords)?.name ?? one.taskID;

    for (const question of questions) {
      listed.push({ question, task });
    }
  }

  return listed;
}

type PendingQuestion = z.infer<typeof pendingQuestion>;

function buildPendingQuestion(entry: ListedQuestion, tool: string, nowMs: number): PendingQuestion {
  const question = entry.question;
  const isDeferred = question.laterUntilMs !== null && question.laterUntilMs > nowMs;

  const sentence = match(question.description)
    .with({ kind: 'drawn' }, (drawn) => drawn.value.sentence)
    .with({ kind: 'failed' }, () => `A proposal to run ${tool}`)
    .exhaustive();

  return {
    shortID: question.shortID,
    tool,
    task: entry.task,
    state: isDeferred ? 'deferred' : 'pending',
    lapsesAt: question.expiry === null ? null : new Date(question.expiry.atMs).toISOString(),
    seen:
      question.seenAtMs === null
        ? 'not seen yet'
        : `seen ${new Date(question.seenAtMs).toISOString()}`,
    sentence,
  };
}
