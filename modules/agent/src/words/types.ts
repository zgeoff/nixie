import type {
  ActionResult,
  Actor,
  Issue,
  JsonObject,
  ShortIDs,
  SubjectRef,
  WiredRead,
} from '@heynixie/kernel';
import type { TriggerListing } from '@heynixie/threads';
import type { bindShortIDs } from './bind-short-ids.ts';

export type SchemaNode = Readonly<Record<string, unknown>>;

export type ValuePath = readonly (string | number)[];

// A value at a path that its schema node marks with a field mark.
export interface FieldSlot {
  readonly path: ValuePath;
  readonly value: unknown;

  // The subject types an ID field may name: more than one when union branches name different types.
  readonly subjectTypes: readonly string[];
}

// The file is there, and what nixie keeps of it can't be read.
export interface DamagedFile {
  readonly kind: 'damaged';
}

export type TranslatedInput =
  | { readonly kind: 'translated'; readonly value: unknown }
  | {
      readonly kind: 'invalid';
      readonly issues: readonly { readonly path: ValuePath; readonly message: string }[];
    };

// The zone that times are read and shown in, and the transaction to read in. A value that holds a
// time needs one of them: with no zone, the zone is read in the transaction.
export interface WordsPlace {
  readonly zone?: string;
  readonly wired?: WiredRead;

  // Who wrote an input. A short ID of a record that this actor can't open names nothing, so the
  // answer is the one for an ID that nixie never had.
  readonly actor?: Pick<Actor, 'id'>;
}

export interface WordsReader extends WordsPlace {
  // The thread whose files the words may name, or null to show each file by its ID alone.
  readonly threadID: string | null;

  // Shown, as a model reads them, unless a program reads the value: Date takes no weekday.
  readonly times?: 'shown' | 'exact';

  // Shown, as a model reads them, unless nixie's own code reads the value by the fields' own names.
  readonly names?: 'shown' | 'own';
}

// What a thread may wait for now.
export type ReadTriggers = (
  wired: WiredRead,
  threadID: string,
) => Promise<readonly TriggerListing[]>;

// Text that nixie didn't write, and where it sits in the value.
export interface MarkedWords {
  readonly path: ValuePath;
  readonly value: string;
}

export interface ShownOutput {
  readonly value: unknown;

  // Where the value holds a file that the thread may open or a damaged one, with its short ID.
  readonly files: readonly ValuePath[];
  readonly outside: readonly MarkedWords[];

  // The texts that a model wrote. One that may be from outside too counts only as outside text.
  readonly modelTexts: readonly MarkedWords[];
}

// What the user changed on the card of a call.
export type UserEdits = NonNullable<Extract<ActionResult, { readonly kind: 'done' }>['edits']>;

// Turns IDs, times and files into what a model reads, and back, by the marks on a value's schema.
export interface ModelWords {
  readonly readZone: (wired: WiredRead) => Promise<string>;
  readonly resolveInput: (
    schema: SchemaNode,
    input: unknown,
    at?: WordsPlace,
  ) => Promise<TranslatedInput>;
  readonly resolveOutput: (
    schema: unknown,
    value: unknown,
    reader: WordsReader,
  ) => Promise<ShownOutput>;
  readonly buildSchema: (schema: SchemaNode) => JsonObject;

  // What was wrong with an input, by the names that the model reads for its fields.
  readonly buildIssues: (schema: SchemaNode, issues: readonly Issue[]) => readonly Issue[];

  // The agent gives it the host's short IDs as it starts.
  readonly [bindShortIDs]: (shortIDs: ShortIDs) => void;
}

// The short IDs of one transaction, or of transactions of their own.
export interface BoundShortIDs {
  readonly readShortID: (subject: SubjectRef) => Promise<string | null>;
  readonly resolve: (shortID: string) => Promise<SubjectRef | null>;
}
