import type {
  ActionResult,
  Listing,
  Log,
  RulingReason,
  ServiceContext,
  WiredRead,
} from '@heynixie/kernel';
import type { Message } from '@heynixie/threads';
import type {
  InstructionGate,
  ThreadMessage,
  ToolOutcome,
  ToolSpec,
  ToolStep,
  ToolSurface,
  ToolUse,
} from '../types.ts';
import type { ModelWords, ReadTriggers } from '../words/types.ts';
import type { WordingFaults } from './create-wording-faults.ts';
import type { ToolWords } from './list/create-tool-words.ts';

// The thread that reads a message.
export interface MessageReader {
  readonly threadID: string;

  // The operation behind a late result, whether or not this thread may run it. null once no
  // installed feature has it.
  readonly findListing: (operation: string) => Listing | null;

  // The zone the message's times are shown in. Left out, it is the user's now.
  readonly zone?: string;

  // The words go to the user's own page.
  readonly isForUser?: true;

  // Nothing asks for the words again, so a read that fails says so at once, where a thread's own
  // reader tries again.
  readonly triesOnce?: true;

  // What to call the user, for a thread that may not know who they are. The words then name no device
  // of theirs and no other thread. Left out, they say it all.
  readonly standInName?: string;
}

// What to call a thread in a sentence.
export interface ThreadNames {
  // For another thread to read, such as the conversation, or a task by its name.
  readonly other: string;
}

// The items a result shows the model, such as a skill a read returned, from the result's value with
// full IDs.
type ListShownItems = (operation: string, value: unknown) => readonly string[];

// How a model reads the tool of one operation. What is left out reads as the operation says it.
export interface ToolWording {
  readonly name?: string;
  readonly description?: string;

  // The description of each field of the input, by the field's name.
  readonly fields?: Readonly<Record<string, string>>;

  // What the description adds for a thread that also has the tool of another operation, by that
  // operation's name, such as a sentence that names the other tool.
  readonly alongside?: Readonly<Record<string, string>>;
}

// What the words of tools and messages take from the distribution. No surface sees any of it.
export interface WordingOptions {
  // By operation, for one that names no tool and has no words for this distribution's model, such as
  // the kernel's own. Words for an operation that isn't installed count for nothing.
  readonly toolWording?: Readonly<Record<string, ToolWording>>;

  // Asked before each operation runs, whichever surface the model used. Left out, no tool has
  // instructions to read first.
  readonly gate?: InstructionGate;

  // Left out, or null for a thread, its short ID names it.
  readonly readThreadNames?: (wired: WiredRead, threadID: string) => Promise<ThreadNames | null>;

  // Why an action waits or was refused, for whoever knows who ruled on it. null, or left out, gives
  // the reason's own text. ownerAtStart is the user's configured name as it opens a sentence.
  readonly wordRuling?: (
    reason: RulingReason,
    ruling: 'held' | 'denied',
    ownerAtStart: string,
  ) => string | null;

  // The name the user's messages show as their sender, and that every text uses.
  readonly ownerName: string;

  // Fills each trigger field of the tools. Left out, or with nothing to wait for, a trigger field takes
  // any trigger by name.
  readonly triggers?: ReadTriggers;
  readonly listShownItems?: ListShownItems;
}

// The operations that every surface shows from the start, by full name, and a model finds the rest. One
// that isn't installed counts for nothing, and one that takes a trigger is refused.
export type StartsLoaded = 'all' | readonly string[];

export interface SurfaceOptions extends WordingOptions {
  readonly startsLoaded: StartsLoaded;
}

// What the words and the tools read of nixie once it starts.
export interface WordsHost extends Pick<ServiceContext, 'shortIDs' | 'findListing'> {
  readonly clock: Pick<ServiceContext['clock'], 'now'>;
  readonly words: ModelWords;

  // 12 random hex characters, which close a block of text that nixie didn't write.
  readonly newFence: () => string;

  // A transaction of its own, for a tool use, which runs outside any.
  readonly read: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;

  // Hears of each message and result that nixie could not show, by its source and the class of the
  // error, whose own text may quote words.
  readonly log: Log;
}

// What the agent gives each surface as nixie starts.
export interface SurfaceHost extends Omit<WordsHost, 'log'> {
  readonly ownerName: string;

  // The listings as tools for a model, in the same order.
  readonly buildSpecs: (listings: readonly Listing[]) => readonly ToolSpec[];

  // A tool's form as text, for a model that reads it in a result.
  readonly renderForm: (listing: Listing) => string;
}

// An operation that a thread is offered now.
export interface OfferedOperation {
  readonly listing: Listing;

  // Whether a surface shows it from the start, or leaves it for the model to find.
  readonly startsLoaded: boolean;
}

// The operations that one feature or one connected server gives a thread.
export interface OfferedArea {
  readonly name: string;

  // One line that says what it is, or null when it gives none.
  readonly about: string | null;
  readonly isFromOutside: boolean;
  readonly listings: readonly Listing[];
}

export interface NamedOperation {
  readonly operation: string;

  // As the model writes it.
  readonly name: string;
}

export interface ToolRunOptions {
  // Looks at a use before its action begins, after the instructions of its own tool. It returns what
  // the use comes to in place of the action, or null to go on. A use whose action already began, such as
  // before a restart, skips both.
  readonly check?: () => Promise<ToolOutcome | null>;

  // Words an action that ended as done, for a surface that says more than its result.
  readonly wordDone?: (
    done: Extract<ActionResult, { readonly kind: 'done' }>,
  ) => Promise<ToolOutcome>;

  // The listing as the surface shows it, for a tool whose words the surface makes for each thread. A
  // refused input brings the form of now only when it differs from the one that the model holds.
  readonly wordShown?: (listing: Listing) => Promise<Listing>;
}

// One step of a thread, as a surface has it: only the operations that no other surface keeps to
// itself. It acts through runToolUse alone, so nothing gets past the instruction gate.
export interface SurfaceStep extends Pick<ToolStep, 'thread' | 'stopped'> {
  // What the thread is offered now, as the kernel lists it.
  readonly listOperations: (wired: WiredRead) => Promise<readonly OfferedOperation[]>;

  // The same under the names and the words the distribution gives them, with each trigger field filled
  // with what the thread may wait for now. They come by tool name, so two reads of one list are equal.
  readonly readOffered: (wired: WiredRead) => Promise<readonly OfferedOperation[]>;

  // The operation behind a name that a model uses, or null when the surface has no such tool.
  readonly findListing: (name: string) => Listing | null;

  // What a use of these operations comes to while the model has their instructions yet to read, in one
  // text, or null once it has read them all.
  readonly readInstructions: (
    use: ToolUse,
    named: readonly NamedOperation[],
  ) => Promise<ToolOutcome | null>;

  // Runs the operation that the use names, from the gate to the words of its result.
  readonly runToolUse: (use: ToolUse, options?: ToolRunOptions) => Promise<ToolOutcome>;
}

export interface ToolListOptions {
  // For a model whose tools can't change once it opens, such as one on a phone call. Nothing else stops
  // a use of its tools, so one whose signal has aborted by the time it would act does nothing.
  readonly list: 'fixed';
}

// The tools of one step of a thread.
export interface OpenedSurface {
  readonly forStep: (step: SurfaceStep, options?: ToolListOptions) => ToolSurface;
}

// One way for a model to use nixie's operations, such as the regular tools or scripts. It knows no
// other, and a distribution lists the ones it wants.
export interface AgentSurface {
  // The operations that this surface alone shows, by full name. The others neither list nor run them.
  // The first starts its work, and the rest are of no use without it.
  readonly operations: readonly string[];
  readonly open: (host: SurfaceHost) => OpenedSurface;
}

// Every surface of a model, joined, and the words of its messages.
export interface OpenedSurfaces {
  readonly forStep: (step: ToolStep, options?: ToolListOptions) => ToolSurface;

  // Words a message as the model reads it. One with nothing left to read has null text, and one the
  // thread itself said is from the assistant.
  readonly wordMessage: (
    wired: WiredRead,
    message: Message,
    reader: MessageReader,
  ) => Promise<ThreadMessage>;
}

// What each part of the wording works with.
export interface SurfaceParts {
  readonly host: WordsHost;
  readonly options: WordingOptions;
  readonly faults: WordingFaults;
  readonly tools: ToolWords;
}

// What marks each operation that a thread is offered.
export interface OfferingParts extends SurfaceParts {
  readonly startsLoaded: StartsLoaded;
}

// Who reads the words, and the transaction and the zone to read in.
export interface PlacedReader {
  readonly wired: WiredRead;
  readonly zone: string;
  readonly threadID: string;

  // The words go to the user's own page.
  readonly isForUser?: true;

  // A read that fails is not tried again.
  readonly triesOnce?: true;
}
