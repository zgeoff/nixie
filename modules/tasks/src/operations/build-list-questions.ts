import { done } from '@heynixie/kernel';
import type {
  ActionOrigin,
  Operation,
  Question,
  ReadTx,
  SubjectRef,
  WiredRead,
} from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE, findAskingThread } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { READS_TASKS, TASK_SUBJECT_TYPE } from '../constants.ts';
import { pickEventWords } from '../state/pick-event-words.ts';
import type { TasksScope } from '../types.ts';
import { parseDefinitionWords } from '../work/state/parse-definition-words.ts';

const DESCRIPTION = [
  "Lists the proposals that wait for {{ owner.name }}'s review, yours from the work you do now and those of each task you may inspect, each with its ID, the tool it would run, the task that made it, when it lapses, whether {{ owner.name }} has seen it and the line its card shows.",
  'Use it before you propose something, so you never propose what already waits, and to find one of yours to take back with proposals_withdraw.',
  'Only {{ owner.name }} approves or declines a proposal.',
].join(' ');

const listQuestionsInput = z.strictObject({
  by: z
    .enum(['me', 'tasks'])
    .exactOptional()
    .describe(
      'me for your own proposals, or tasks for those of the tasks you may inspect. Leave it out for both.',
    ),
  tool: z
    .string()
    .exactOptional()
    .describe('Only proposals to run one tool, by its tool name. Leave it out for every tool.'),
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

export interface ProposingTask {
  readonly taskID: string;
  readonly eventID: string;
}

type Caller = Pick<ActionOrigin, 'actor' | 'cause'>;

export interface ListQuestionsOptions {
  // The name of the tool that runs an operation, or the operation itself when no tool does.
  readonly toToolName: (operation: string) => string;

  // Whether an actor is the user.
  readonly isOwner: (actor: Caller['actor']) => boolean;

  // Every task, the oldest first, each with the event that holds its name.
  readonly readTasks: (tx: ReadTx<TasksScope>) => Promise<readonly ProposingTask[]>;

  // Whether the caller may read the task's proposals beside its own.
  readonly mayInspect: (wired: WiredRead, caller: Caller, task: SubjectRef) => Promise<boolean>;
}

// The caller's own open questions, and those of each task it may inspect. Reading one gives no say
// over it: only who proposed it can take it back, which the kernel decides.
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
      const listed = await readListedQuestions(tx, options, input, tx.action);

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
  caller: Caller,
): Promise<readonly ListedQuestion[]> {
  const own = await readOwnQuestions(tx, options, caller);

  const ofOwn = input.by === 'tasks' ? [] : own.map((question) => ({ question, task: null }));
  const ofTasks = input.by === 'me' ? [] : await readTaskQuestions(tx, options, { caller, own });
  const listed = [...ofOwn, ...ofTasks];

  return listed.toSorted((left, right) => left.question.raisedAtMs - right.question.raisedAtMs);
}

// Every question is the user's to answer, so the user reads what the named thread asked, whoever
// proposed it. Anyone else reads what it proposed itself, in the work it does now.
function readOwnQuestions(
  tx: ReadTx<TasksScope>,
  options: ListQuestionsOptions,
  caller: Caller,
): Promise<readonly OpenQuestion[]> {
  if (!options.isOwner(caller.actor)) {
    return tx.readOpenQuestions({ own: true });
  }

  const threadID = findAskingThread(caller.cause);

  return threadID === null
    ? Promise.resolve([])
    : tx.readOpenQuestions({ type: THREAD_SUBJECT_TYPE, id: threadID });
}

interface Inspection {
  readonly caller: Caller;
  readonly own: readonly OpenQuestion[];
}

async function readTaskQuestions(
  tx: ReadTx<TasksScope>,
  options: ListQuestionsOptions,
  inspection: Inspection,
): Promise<readonly ListedQuestion[]> {
  const tasks = await options.readTasks(tx);

  const ownIDs = new Set(inspection.own.map((question) => question.id));

  const listed: ListedQuestion[] = [];

  for (const one of tasks) {
    const subject = { type: TASK_SUBJECT_TYPE, id: one.taskID };

    const asked = await tx.readOpenQuestions(subject);

    const others = asked.filter((question) => !ownIDs.has(question.id));

    if (others.length === 0 || !(await options.mayInspect(tx.wired, inspection.caller, subject))) {
      continue;
    }

    const opened = await tx.readPayload(one.eventID);

    const task = pickEventWords(opened, parseDefinitionWords)?.name ?? one.taskID;

    for (const question of others) {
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
