import type { ModelThreads, SummaryTarget } from '@heynixie/agent';
import type { Actor, SubjectRef, WiredPort, WiredRead, WiredReadPort } from '@heynixie/kernel';
import type { Threads, Waits } from '@heynixie/threads';
import type { FindPrice, QuestionFamily, TaskTool } from '../types.ts';
import type { TASK_MESSAGE_TYPES } from './messages/task-message-types.ts';

// What a task's prompt shows of nixie's own context. Each part is on unless the task was created
// without it.
export interface TaskContext {
  readonly persona: boolean;
  readonly memory: boolean;
}

// The task a system prompt is rendered for.
export interface WorkFrame {
  readonly name: string;
  readonly brief: string;

  // true for a task that keeps its one thread between runs, and reports at the end of each.
  readonly isOngoing: boolean;
  readonly context: TaskContext;
}

// The rules that would let one task run without asking, in words.
export interface RuleProposal {
  readonly changes: readonly string[];

  // Operations that a rule left as it is may still ask about, and those a deny refuses in each run.
  readonly mayStillAsk: readonly string[];
  readonly refused: readonly string[];

  // What asks wherever the rules stand, as words for the assistant.
  readonly elsewhere: string;
}

// What rules for a task would cover: the type of its runs, and the operations it was given by name,
// which are none for a task that was given everything.
export interface TaskGrant {
  // the task in full words, as they stand inside a sentence, such as: the task "Sort mail"
  readonly name: string;
  readonly runType: string;
  readonly operations: readonly string[];

  // the places outside nixie that its tools may reach
  readonly places: readonly string[];

  // each limit, skill and account that the card shows, with what stood before a change, or null
  readonly settings: readonly {
    readonly label: string;
    readonly before: readonly string[] | null;
    readonly after: readonly string[];
  }[];

  // the tools and places before a change that gives the task more, or null for a first card
  readonly had: Pick<TaskGrant, 'operations' | 'places'> | null;

  // false for a one-off that started at once
  readonly runsAgain: boolean;
}

// The rules feature, as far as tasks needs it. The distribution passes its ports.
export interface TaskRules {
  // Has nixie ask the user for the rules that let the task run without asking, on one card, and says what
  // it asks. Null when none are due. The cause is what led to the task, which the card names.
  readonly offer: WiredPort<
    [task: SubjectRef, grant: TaskGrant, cause: readonly SubjectRef[]],
    RuleProposal | null
  >;

  // Takes back what a yes to the task's rules added, once the task has ended, and closes a card that waits.
  readonly takeBack: WiredPort<[task: SubjectRef], void>;
}

// Something a task was given: an operation, an area or a trigger.
export interface TaskAction {
  readonly name: string;

  // What answered to the name as the task was created: a tool of nixie's own, one that a server
  // lists, or the trigger the task waits for.
  readonly source: 'nixie' | 'server' | 'trigger';
}

export interface CreateTasksOptions {
  // The tools a task may be given, each with the operation it names. It is asked each time, since a
  // server's tools come and go while nixie runs.
  readonly listTools: () => readonly TaskTool[];

  // Renders a task's system prompt as each step begins.
  readonly renderSystem: (wired: WiredRead, task: WorkFrame) => Promise<string>;

  // The words that ask a task's model for a summary. Left out, the agent's own.
  readonly renderCompaction?: (
    wired: WiredRead,
    threadID: string,
    summary: SummaryTarget,
  ) => Promise<string>;

  // The operations a task's context sources run, such as the one that reads memory. A task keeps them
  // whatever it was given. It is asked as a run opens, so the distribution may list them later.
  readonly listContextOperations?: () => readonly string[];

  // The ID that the task an import creates next takes, so what the earlier system kept under that ID
  // stays with it, or null to make one. No task may hold it yet. A running nixie leaves it out.
  readonly readCarriedTaskID?: () => string | null;

  // What every task keeps of the feature that tells the time: all its operations, by their area, and
  // the triggers that any wait of a task may hear.
  readonly time: { readonly area: string; readonly triggers: readonly string[] };

  // The user's configured name, such as your human.
  readonly ownerName: string;

  // Whether an actor is the user, whose own page calls them you.
  readonly isOwner: (actor: Actor) => boolean;
  readonly findPrice: FindPrice;

  // false while nixie knows no price for the tasks' model, so no dollar limit can be kept.
  readonly hasPrices: WiredReadPort<[], boolean>;

  // How many messages in a row threads may wake each other with, as the threads service counts them.
  readonly wakeLimit: number;

  // The rules that let a task run without asking, or null in an app whose tasks propose none.
  readonly rules: TaskRules | null;

  // The family each operation's question lists under, for each operation that isn't a plain action.
  readonly family?: Readonly<Record<string, QuestionFamily>>;

  // How often one run may use an operation, such as one that few uses do well. One left out has no
  // limit.
  readonly maxActions?: Readonly<Record<string, number>>;

  // How many tasks run at once. The rest wait their turn.
  readonly slots?: number;
}

// What the feature's own code works through.
export interface TaskParts {
  readonly work: ModelThreads;
  readonly messages: Threads<typeof TASK_MESSAGE_TYPES>;
  readonly waits: Waits;
  readonly options: CreateTasksOptions;
}
