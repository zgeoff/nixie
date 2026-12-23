import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import type { AnyRoute } from '@tanstack/react-router';
import type { ComponentType, ReactNode } from 'react';
import type { MessageSend } from '../unsent/build-message-send.ts';

export interface SubjectRef {
  readonly type: string;
  readonly id: string;
}

// The reads to do again when the stream sends an event whose kind starts with the prefix.
export interface LiveWatch {
  readonly eventKindPrefix: string;
  readonly operations: readonly OperationName[];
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

// A record that words came from, such as the run that sent a file, which a forget may also offer to
// forget.
export interface SourceRef {
  readonly sender: string;
  readonly type: string;
  readonly id: string;
}

export interface SourceOfferProps {
  readonly sources: readonly SourceRef[];
}

interface ModuleProviderProps {
  readonly children: ReactNode;

  // signs the owner out, with a notice, when nixie refuses the session
  readonly onSignedOut: () => void;
}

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

  // What a lock that you press would end in any tab of this browser, such as "Your call ends." The
  // page asks before it locks. null for nothing.
  readonly describeLock?: (read: ReadAct) => Promise<string | null>;

  // What the cover still offers while the browser is locked, such as a call's "Hang up". It shows
  // outside the module's Provider, because a lock drops everything that shows what nixie holds.
  readonly OnCover?: ComponentType;

  readonly useTimelineNotes?: () => TimelineNotes;
  readonly FileView?: ComponentType<{ readonly file: string }>;
  readonly SourceOffer?: ComponentType<SourceOfferProps>;
}
