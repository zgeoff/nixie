import type { ModelThreads, SummaryTarget } from '@heynixie/agent';
import type {
  ActionOrigin,
  Actor,
  SubjectRef,
  WiredPort,
  WiredRead,
  WiredReadPort,
} from '@heynixie/kernel';
import type { Threads, Waits } from '@heynixie/threads';
import type { FindPrice, TaskItemRow, TaskTool } from '../types.ts';
import type { TASK_MESSAGE_TYPES } from './messages/task-message-types.ts';
import type { PassedView } from './passed/passed-view.ts';
import type { TaskDefinition, WholeDefinition } from './state/stored-definition.ts';
import type { WorkRow } from './view/work-row.ts';

// A task's row, with all that it was given read.
export interface TaskItem extends Omit<TaskItemRow, 'definition' | 'covered'> {
  readonly definition: TaskDefinition;

  // What it had when the user's rules last covered all of it, or null before that.
  readonly covered: TaskDefinition | null;
}

// A task with its places, which its row can't hold.
export interface WholeTask extends Omit<TaskItem, 'definition' | 'covered'> {
  readonly definition: WholeDefinition;
  readonly covered: WholeDefinition | null;
}

// What a task's prompt shows of nixie's own context. Each part is on unless the task was created
// without it.
export interface TaskContext {
  readonly persona: boolean;
  readonly memory: boolean;
}

// What asked for a task.
export interface TaskStarter {
  // The task that did, or null for the user and for a thread that is no task's.
  readonly taskID: string | null;

  // The thread that did, which for the user alone is the conversation.
  readonly threadID: string;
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
  readonly refusedPlaces: readonly string[];

  // how other rules decide calls beyond the grant's places
  readonly elsewhere: string;
}

// What rules for a task would cover: the type of its runs, and the operations of every tool it gets.
export interface TaskGrant {
  // the task in full words, as they stand inside a sentence, such as: the task "Sort mail"
  readonly name: string;
  readonly runType: string;
  readonly operations: readonly string[];

  // the places outside nixie that its tools may reach
  readonly places: readonly string[];

  // each skill and account that the card shows, with what stood before a change, or null
  readonly settings: readonly TaskSetting[];

  // the tools and places before a change that gives the task more, or null for a first card
  readonly had: Pick<TaskGrant, 'operations' | 'places'> | null;

  // false for a one-off that started at once
  readonly runsAgain: boolean;
}

// One line of the card for what a task has beside its tools and places.
export interface TaskSetting {
  readonly label: string;

  // null when it stays as it is.
  readonly before: readonly string[] | null;
  readonly after: readonly string[];
}

// The rules feature, as far as tasks needs it. The distribution passes its ports.
export interface TaskRules {
  // Has nixie ask the user for the rules that let the task run without asking, on one card in place of any
  // that waits, and says what it asks. Null when none are due. The cause is what led to the offer, which
  // the card names.
  readonly offer: WiredPort<
    [task: SubjectRef, grant: TaskGrant, cause: readonly SubjectRef[]],
    RuleProposal | null
  >;

  // Each place in the one form that rules compare, or why one of them is no place.
  readonly parsePlaces: (
    lines: readonly string[],
  ) =>
    | { readonly kind: 'parsed'; readonly places: readonly string[] }
    | { readonly kind: 'invalid'; readonly sentence: string };

  // The places asked for that none of the others covers. Both hold parsed places.
  readonly collectWiderPlaces: (
    asked: readonly string[],
    had: readonly string[],
  ) => readonly string[];

  // Takes out of what a yes added each tool and place that the task does not have.
  readonly trim: WiredPort<
    [
      task: SubjectRef,
      kept: Pick<TaskGrant, 'operations' | 'places'>,
      history?: readonly (readonly [seq: number, kept: Pick<TaskGrant, 'operations' | 'places'>])[],
    ],
    void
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

// What started a run, and whether it came late.
export interface StartedBy {
  readonly on: string;
  readonly dueAtMs: number | null;
  readonly isLate: boolean;
}

// A model that the user marked for tasks, by the name they gave it.
export interface NamedModel {
  readonly name: string;
  readonly about: string;
}

// An account that the user connected and that is on.
export interface TaskAccount extends SubjectRef {
  readonly name: string;

  // When the user connected it, so one that came while a card waited joins no task by itself.
  readonly connectedAtMs: number;
}

// Something that can start a task, with the words for one that has none of its own.
interface TaskTrigger {
  readonly name: string;
  readonly description: string;
}

// The operations that a task gets or lacks by a setting of its own, whatever its list of tools says.
export interface SettingTools {
  // A task with memory gets those that read it. A list has to name those that write. A task without
  // memory gets neither.
  readonly memoryReads: readonly string[];
  readonly memoryWrites: readonly string[];

  // A task gets these with its skills, and never by name.
  readonly skillReads: readonly string[];

  // What helps to start a task. One that may start others gets these with that tool, and no other task
  // gets them.
  readonly starterReads: readonly string[];
}

// Other work that the list of tasks shows, under its own label.
interface OtherWork {
  readonly label: string;

  // null while there is nothing to show a region for.
  readonly read: WiredReadPort<[], readonly WorkRow[] | null>;
}

// What a feature says of the skills a task would be given: all of them stand, or the names that don't
// beside those the caller could have named.
export type PickedSkills =
  | { readonly kind: 'found' }
  | {
      readonly kind: 'unknown';
      readonly unknown: readonly string[];
      readonly skills: readonly string[];
    };

// A time of a task's trigger that came late, or that passed and never came.
interface PassedStart {
  readonly dueAtMs: number;

  // null: it never came, and reason says why.
  readonly cameAtMs: number | null;

  // How many earlier times went by unheard with it.
  readonly missed: number;
  readonly reason: string | null;
}

interface PassedQuery {
  readonly waitID: string;
  readonly sinceMs: number;
}

export interface CreateTasksOptions {
  // The thread that starts tasks and hears what they report.
  readonly threadID: string;

  // The tools a task may be given, each with the operation it names. It is asked each time, since a
  // server's tools come and go while nixie runs.
  readonly listTools: () => readonly TaskTool[];

  // The name of the tool that runs an operation.
  readonly toToolName: (operation: string) => string;

  // The triggers that a task may wait for.
  readonly listTriggers: () => readonly TaskTrigger[];

  readonly settingTools: SettingTools;

  // The models that the user marked for tasks.
  readonly listModels: WiredReadPort<[], readonly NamedModel[]>;

  // Whether the caller of proposals_list may read a task's open proposals beside its own, such as
  // under a grant the user gave it. It gives no say over them. Left out, no caller reads another's.
  readonly mayInspectProposals?: WiredReadPort<
    [caller: Pick<ActionOrigin, 'actor' | 'cause'>, task: SubjectRef],
    boolean
  >;

  // Checks the skills that a task is given. Left out, no task can be given a list of them.
  readonly pickSkills?: WiredReadPort<
    [action: Pick<ActionOrigin, 'actor' | 'cause'>, names: readonly string[]],
    PickedSkills
  >;

  // The user's accounts that are on, from each feature that has some, and each type an account can have.
  // A task is held to its accounts of every type, so it gets none of one it had none of. Left out, there
  // are no accounts.
  readonly accounts?: {
    readonly types: readonly string[];
    readonly list: WiredReadPort<[], readonly TaskAccount[]>;
  };

  // The times of one wait that came late or went by. Left out, no trigger tells of any.
  readonly readPassed?: WiredReadPort<[query: PassedQuery], readonly PassedStart[]>;

  // Work beside tasks that the list of tasks shows. Left out, there is none.
  readonly otherWork?: readonly OtherWork[];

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

  // What every task keeps of the feature that tells the time: all its operations, by their area, and
  // the triggers that any wait of a task may hear.
  readonly time: { readonly area: string; readonly triggers: readonly string[] };

  // The user's configured name, such as your human.
  readonly ownerName: string;

  // Whether an actor is the user, whose own page calls them you.
  readonly isOwner: (actor: Actor) => boolean;
  readonly findPrice: FindPrice;

  // The rules that let a task run without asking, or null in an app whose tasks propose none.
  readonly rules: TaskRules | null;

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

// A time that came late, or that started nothing, with the task it was for.
export interface TaskPassed extends PassedView {
  readonly taskID: string;
}
