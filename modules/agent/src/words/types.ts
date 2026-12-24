import type { JsonObject, ShortIDs, SubjectRef, WiredRead } from '@heynixie/kernel';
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
}

export interface WordsReader extends WordsPlace {
  // The thread whose files the words may name, or null to show each file by its ID alone.
  readonly threadID: string | null;

  // Shown, as a model reads them, unless a program reads the value: Date takes no weekday.
  readonly times?: 'shown' | 'exact';
}

// What a thread may wait for now.
export type ReadTriggers = (
  wired: WiredRead,
  threadID: string,
) => Promise<readonly TriggerListing[]>;

// Text that came from outside nixie, and where it sits in the value.
export interface OutsideWords {
  readonly path: ValuePath;
  readonly value: string;
}

export interface ShownOutput {
  readonly value: unknown;

  // Where the value holds a file that the thread may open or a damaged one, with its short ID.
  readonly files: readonly ValuePath[];

  // Each file whose name, type and size the value holds. Whoever keeps the words names each as a source,
  // so a forget of the file erases them.
  readonly namedFiles: readonly SubjectRef[];
  readonly outside: readonly OutsideWords[];
}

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

  // The agent gives it the host's short IDs as it starts.
  readonly [bindShortIDs]: (shortIDs: ShortIDs) => void;
}

// The short IDs of one transaction, or of transactions of their own.
export interface BoundShortIDs {
  readonly readShortID: (subject: SubjectRef) => Promise<string | null>;
  readonly resolve: (shortID: string) => Promise<SubjectRef | null>;
}
