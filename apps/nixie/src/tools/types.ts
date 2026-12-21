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
