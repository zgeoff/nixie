import type { InstructionGate } from '@heynixie/agent';
import type { ShortIDs, WiredRead } from '@heynixie/kernel';

export interface ToolSurfaceOptions {
  readonly gate: InstructionGate | null;
  readonly shortIDs: ShortIDs;

  // The IANA zone times read and print in, such as Australia/Sydney.
  readonly zone: () => string;

  // The marks of the items a result delivers, such as a skill a read returned, from the result's
  // value with full IDs. null for a distribution with nothing to mark.
  readonly collectResultMarks: ((operation: string, value: unknown) => readonly string[]) | null;

  // What a thread reads of a file a result shows. Without it, a file shows only its short ID.
  readonly readFile?: ReadShownFile;

  // What a thread may wait for now, by the thread's ID, which fills each trigger field of its tools.
  // Without it, or with nothing to wait for, a trigger field takes any trigger by name.
  readonly triggers?: (threadID: string) => readonly TriggerListing[];

  // Hears of each message or result that could not be put in words. Its reader then reads that nixie
  // could not show it, so one bad value never keeps a thread from going on.
  readonly report?: (failure: UnwordedFailure) => void;
}

// Which message or operation it was, and the class of the error, whose own text may quote words.
export interface UnwordedFailure {
  readonly source: string;
  readonly error: string;
}

// A trigger as a thread that may wait for it sees it: when it fires, and the JSON Schema of what a
// wait may ask of it.
export interface TriggerListing {
  readonly on: string;
  readonly description: string;
  readonly match: SchemaNode;
}

// The file as the thread may read it, or null when the thread may not open it. It reads inside the
// caller's transaction when the caller passes its handle.
export type ReadShownFile = (
  threadID: string,
  fileID: string,
  wired?: WiredRead,
) => Promise<ShownFile | null>;

export interface ShownFile {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: number;
}

export type ValuePath = readonly (string | number)[];

export type SchemaNode = Readonly<Record<string, unknown>>;

// A value at a path that its schema node marks with a field mark.
export interface FieldSlot {
  readonly path: ValuePath;
  readonly value: unknown;

  // The subject types an ID field may name: more than one when union branches name different types.
  readonly subjectTypes: readonly string[];
}

export type Translated =
  | { readonly kind: 'translated'; readonly value: unknown }
  | {
      readonly kind: 'invalid';
      readonly issues: readonly { readonly path: ValuePath; readonly message: string }[];
    };
