import type { InstructionGate, SurfaceHost } from '@heynixie/agent';
import type { Log, RulingReason, SubjectRef, WiredRead } from '@heynixie/kernel';
import type { TriggerListing } from '@heynixie/threads';
import type { WordingFaults } from './create-wording-faults.ts';
import type { ToolWords } from './list/create-tool-words.ts';

// What to call a thread in a sentence.
export interface ThreadNames {
  // For another thread to read, such as the conversation, or a task by its name.
  readonly other: string;

  // What the name comes from, such as the task. Forgetting one erases each copy of the name.
  readonly sources: readonly SubjectRef[];
}

// What a thread may wait for now.
export type ReadTriggers = (
  wired: WiredRead,
  threadID: string,
) => Promise<readonly TriggerListing[]>;

// The items a result shows the model, such as a skill a read returned, from the result's value with
// full IDs.
export type ListShownItems = (operation: string, value: unknown) => readonly string[];

// How a model reads the tool of one operation. What is left out reads as the operation says it.
export interface ToolWording {
  readonly name?: string;
  readonly description?: string;

  // The description of each field of the input, by the field's name.
  readonly fields?: Readonly<Record<string, string>>;
}

export interface ToolSurfaceOptions {
  // The operations, by full name, whose tools the model holds from the start. The rest wait for a
  // search. all leaves out only those that take a trigger.
  readonly startsLoaded: readonly string[] | 'all';

  // By operation, for one that names no tool and has no words for this distribution's model, such as
  // the kernel's own.
  readonly tools?: Readonly<Record<string, ToolWording>>;

  // Left out, no tool has instructions to read first.
  readonly gate?: InstructionGate;
  readonly threadNames: (wired: WiredRead, threadID: string) => Promise<ThreadNames>;

  // Why an action waits or was refused, for whoever knows who ruled on it. null, or left out, gives
  // the reason's own text.
  readonly wordRuling?: (reason: RulingReason, ruling: 'held' | 'denied') => string | null;

  // The user's configured name.
  readonly ownerName: string;

  // Fills each trigger field of the tools. Left out, or with nothing to wait for, a trigger field takes
  // any trigger by name.
  readonly triggers?: ReadTriggers;
  readonly listShownItems?: ListShownItems;

  // Hears of each message and result that nixie could not show, by its source and the class of the
  // error, whose own text may quote words.
  readonly log: Log;
}

// What each part of the surface works with.
export interface SurfaceParts {
  readonly host: SurfaceHost;
  readonly options: ToolSurfaceOptions;
  readonly faults: WordingFaults;
  readonly tools: ToolWords;
}

// Who reads the words, and the transaction and the zone to read in.
export interface PlacedReader {
  readonly wired: WiredRead;
  readonly zone: string;
  readonly threadID: string;

  // The words go to the user's own page, so a read that fails is tried once.
  readonly isForUser?: true;
}
