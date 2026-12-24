import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import type { AnyRoute } from '@tanstack/react-router';
import type { ComponentType, ReactNode } from 'react';
import type { TapOpener } from '../passkeys/types.ts';
import type { NixieClient } from '../types.ts';
import type { MessageSend } from '../unsent/build-message-send.ts';

export interface SubjectRef {
  readonly type: string;
  readonly id: string;
}

// The reads to do again when the stream sends an event whose kind starts with the prefix.
export interface LiveWatch {
  readonly eventKindPrefix: string;
  readonly operations: readonly OperationName[];

  // The events come in bursts, such as those of a turn, so each read runs at most once a second.
  // Otherwise each event drops the read in flight and starts another.
  readonly isBursty?: true;
}

export interface NavEntry {
  readonly label: string;
  readonly to: string;
  readonly exact?: boolean;
}

// A note a module places in a thread's timeline by time, such as a change made during a turn.
export interface TimelineNote {
  readonly key: string;
  readonly atMs: number;
}

// One module's notes, which it shows itself as one group at the end of each turn.
export interface TimelineNotes {
  readonly notes: readonly TimelineNote[];
  readonly isFailed: boolean;
  readonly retry: () => void;
  readonly render: (notes: readonly TimelineNote[]) => ReactNode;
}

// Something of a module's that a turn showed the model, as it was then.
export interface ShownItem {
  readonly id: string;
  readonly version: number;
}

// How a module shows what a turn showed the model of its own.
export interface ShownItemsView {
  // what the module's items start with in a turn's shownItems, such as memory
  readonly namespace: string;

  // such as: 2 memories
  readonly formatCount: (count: number) => string;
  readonly View: ComponentType<{ readonly items: readonly ShownItem[] }>;
}

export type OperationCall = {
  readonly [Name in OperationName]: { readonly operation: Name; readonly input: InputOf<Name> };
}[OperationName];

// One operation that erases something for good, with its input.
export type ForgetCall = OperationCall;

export interface ForgetLine {
  // such as: 1 note links to it, and stays:
  readonly sentence: string;
  readonly items: readonly string[];
}

export interface ForgetDescription {
  readonly lines: readonly ForgetLine[];

  // The action to run in place of a plain forget, when what you forget was made together with more,
  // such as the code run that made a file. Only the module that owns the subject gives it, or any
  // module when none does, as for an action.
  readonly forget?: ForgetCall;
}

// A file as the page that lists them shows it.
export interface ListedFile {
  readonly file: string;

  // null when its record is damaged
  readonly name: string | null;
  readonly threadID: string | null;
  readonly madeWith: SubjectRef | null;
}

// Where a file or a message came from, such as: From the task “Seed order”
export interface Origin {
  readonly label: string;
  readonly to?: string;

  // The place on the page that to opens.
  readonly hash?: string;
}

// A thread as a message from it shows it.
export interface SourceThread {
  readonly threadID: string;

  // When the message came, so the page can open there, or null for no such place.
  readonly atMs: number | null;
}

interface ModuleProviderProps {
  readonly children: ReactNode;

  // signs the owner out, with a notice, when nixie refuses the session
  readonly onSignedOut: () => void;
}

// What came back from one action, or null while nothing did.
export type ActionResult = OutputOf<'kernel.result'>['result'];

// A read the page shares: every namer that reads the same operation and input gets one cached
// answer, which the module's watch reads again.
export type ReadAct = <Name extends OperationName>(
  name: Name,
  input: InputOf<Name>,
) => Promise<OutputOf<Name>>;

export interface SubjectNamer {
  readonly types: readonly string[];

  // null when the feature has no record of the subject any more
  readonly name: (subject: SubjectRef, read: ReadAct) => Promise<string | null>;
}

// One opt-in content module. The shell reads each module the build lists and imports none.
export interface WebModule {
  readonly name: string;
  readonly nav?: readonly NavEntry[];

  // Left out of the bar and the routes when the session holds none of these operations.
  readonly needs?: readonly string[];
  readonly routes?: (root: AnyRoute) => readonly AnyRoute[];
  readonly watches?: readonly LiveWatch[];

  // Names subjects this module's feature owns, such as a task a question came from or a rule an
  // answer credits, as a noun phrase: the task “Seed order”.
  readonly subjects?: SubjectNamer;

  // This module's own forget of a subject whose type its subjects name. Left out, the page runs
  // kernel.forget.
  readonly forgets?: (subject: SubjectRef) => ForgetCall;

  // What this module's feature keeps that quotes, links to or holds the subject, of any type. null
  // for nothing. openedResult is what came back from the action when you opened its private words on
  // the page, and null otherwise. nixie notes each opening, so never open the words to read them here.
  readonly describeForget?: (
    subject: SubjectRef,
    read: ReadAct,
    openedResult: ActionResult,
  ) => Promise<ForgetDescription | null>;

  // What this module can say of where a file came from. null for nothing.
  readonly describeFile?: (file: ListedFile, read: ReadAct) => Promise<Origin | null>;

  // The page of a thread that this module's feature runs, which a message from it links to. null for
  // any other thread, and for one whose subject was forgotten.
  readonly describeThread?: (thread: SourceThread, read: ReadAct) => Promise<Origin | null>;

  // The operations of this module's feature that erase the user's text for good. The card that asks
  // about one says that backups made before it keep the text.
  readonly erasingOperations?: readonly OperationName[];

  // The operations of this module's feature that run a program. The card that asks about one keeps
  // the program out of its fields and shows it in a closed part, "What nixie will run".
  readonly programOperations?: readonly OperationName[];

  // Each operation that posts what you write on one of this module's pages. The browser keeps an
  // unsent message with the operation's name, and asks here for its input when it sends it.
  readonly sends?: readonly MessageSend[];

  // State the module keeps above every page, such as words the owner has not sent yet.
  readonly Provider?: ComponentType<ModuleProviderProps>;

  // A line above every page, with the shell's own, such as a backup that is late. It draws nothing
  // while it has nothing to say.
  readonly Notice?: ComponentType;

  // What a lock that you press would end in any tab of this browser, such as "Your call ends." The
  // page asks before it locks. null for nothing.
  readonly describeLock?: (read: ReadAct) => Promise<string | null>;

  // What the cover still offers while the browser is locked, such as a call's "Hang up". It shows
  // outside the module's Provider, because a lock drops everything that shows what nixie holds.
  readonly OnCover?: ComponentType;

  // Opens what this module keeps locked, when the tap of a press allows it. One module at most.
  readonly tapOpener?: TapOpener;

  // What you may do next, once this browser added a passkey. null for nothing.
  readonly readPasskeyNote?: (nixie: NixieClient) => Promise<ReactNode>;

  // Whether this module's feature can listen to a recording, which the conversation then offers to
  // attach. Left out: it can't.
  readonly canListen?: boolean;

  readonly shownItems?: ShownItemsView;

  // What this module adds to the timeline of the thread on show. A task's page shows a thread too, so
  // a module whose notes belong to the conversation gives none for any other.
  readonly useTimelineNotes?: (threadID: string) => TimelineNotes;
  readonly FileView?: ComponentType<{ readonly file: string }>;
}
