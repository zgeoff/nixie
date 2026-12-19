import { collectCauseThreads, toThreadRef } from '@heynixie/agent';
import { done } from '@heynixie/kernel';
import type { Operation, Question, ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { READS_TASKS, TASK_SUBJECT_TYPE } from '../constants.ts';
import { findEventText } from '../state/find-event-text.ts';
import type { QuestionFamily, TasksScope } from '../types.ts';

const FAMILIES = ['action', 'skill', 'rule_change', 'mcp', 'prompt'] as const;

// v1's words, which the model already knows this tool by.
const DESCRIPTION = [
  "Lists the proposals that still wait for {{ owner.name }}'s review, yours and those of every task you started, each with its ID, family, the task that made it, when it lapses and whether {{ owner.name }} has seen it, and the line its card shows.",
  'A memory write that a rule holds for approval shows here as an action.',
  'Use it before you propose, so you never propose what already waits, and to find one to take back with proposal.withdraw.',
  'Only {{ owner.name }} approves or declines a proposal.',
].join(' ');

const listQuestionsInput = z.strictObject({
  by: z
    .enum(['me', 'tasks'])
    .exactOptional()
    .describe(
      'me for your own proposals, or tasks for those of the tasks you started. Leave it out for both.',
    ),
  family: z
    .enum(FAMILIES)
    .exactOptional()
    .describe(
      'Only proposals of one kind: action for a call that waits, skill, rule_change for a mandate, mcp for an outside server or tool, or prompt. Leave it out for every kind.',
    ),
});

const pendingQuestion = z.object({
  shortID: z.string(),
  family: z.enum(FAMILIES),
  task: z.string().nullable().describe('the proposing task; null for yours'),
  state: z.enum(['pending', 'deferred']),
  lapsesAt: z.string().nullable(),
  seen: z.string().describe('seen <time> once the owner had the card on screen, else not seen yet'),
  sentence: z.string().describe('the one line the owner reads on the card'),
});

const listQuestionsOutput = z.object({ proposals: z.array(pendingQuestion) });

type ListQuestionsInput = z.infer<typeof listQuestionsInput>;

// v1's proposal_list_pending: the questions that wait on the caller's own thread, and on each task
// that thread started. Only tasks knows which tasks those are, so the kernel learns nothing of them.
export function buildListQuestions(
  family: Readonly<Record<string, QuestionFamily>>,
): Operation<TasksScope, ListQuestionsInput, z.infer<typeof listQuestionsOutput>> {
  return {
    description: DESCRIPTION,
    toolName: 'proposal_list_pending',
    input: listQuestionsInput,
    output: listQuestionsOutput,
    impact: () => READS_TASKS,
    describe: () => ({
      sentence: 'List the questions that wait for an answer',
      fields: [],
      approvingChangesNothing: true,
    }),
    apply: async (tx, input) => {
      const threadID = collectCauseThreads(tx.action.cause)[0] ?? null;

      const listed = await readListedQuestions(tx, input, threadID);

      const proposals = listed
        .map((entry) => buildPendingQuestion(entry, family, tx.nowMs))
        .filter((proposal) => input.family === undefined || proposal.family === input.family);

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
  input: ListQuestionsInput,
  threadID: string | null,
): Promise<readonly ListedQuestion[]> {
  if (threadID === null) {
    return [];
  }

  const isOwnListed = input.by !== 'tasks';
  const isTasksListed = input.by !== 'me';
  const own = isOwnListed ? await tx.readOpenQuestions(toThreadRef(threadID)) : [];
  const ofTasks = isTasksListed ? await readTaskQuestions(tx, threadID) : [];
  const listed = [...own.map((question) => ({ question, task: null })), ...ofTasks];

  return listed.toSorted((left, right) => left.question.raisedAtMs - right.question.raisedAtMs);
}

async function readTaskQuestions(
  tx: ReadTx<TasksScope>,
  threadID: string,
): Promise<readonly ListedQuestion[]> {
  const rows = await tx.db
    .selectFrom('tasks_items')
    .select(['task_id', 'started_event_id'])
    .where('starter_thread', '=', threadID)
    .orderBy('created_at_ms')
    .execute();

  const listed: ListedQuestion[] = [];

  for (const row of rows) {
    const questions = await tx.readOpenQuestions({ type: TASK_SUBJECT_TYPE, id: row.task_id });

    if (questions.length === 0) {
      continue;
    }

    const started = await tx.readPayload(row.started_event_id);

    const task = findEventText(started, 'name') ?? row.task_id;

    for (const question of questions) {
      listed.push({ question, task });
    }
  }

  return listed;
}

type PendingQuestion = z.infer<typeof pendingQuestion>;

function buildPendingQuestion(
  entry: ListedQuestion,
  family: Readonly<Record<string, QuestionFamily>>,
  nowMs: number,
): PendingQuestion {
  const question = entry.question;
  const questionFamily = family[question.operation] ?? 'action';
  const isDeferred = question.laterUntilMs !== null && question.laterUntilMs > nowMs;

  const sentence = match(question.description)
    .with({ kind: 'drawn' }, (drawn) => drawn.value.sentence)
    .with({ kind: 'failed' }, () => `A ${questionFamily} proposal`)
    .exhaustive();

  return {
    shortID: question.shortID,
    family: questionFamily,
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
