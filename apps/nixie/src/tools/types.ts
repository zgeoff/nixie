import type { InstructionGate, OfferTools } from '@heynixie/agent';
import type { ThreadFiles } from '@heynixie/files';
import type { ShortIDs } from '@heynixie/kernel';
import type { TriggerListing } from '@heynixie/threads';

export interface ToolSurfaceOptions {
  readonly gate: InstructionGate | null;
  readonly shortIDs: ShortIDs;

  // The IANA zone times read and print in, such as Australia/Sydney.
  readonly zone: () => string;

  // The operations that reach the model as tools of another shape, by operation.
  readonly offers?: Readonly<Record<string, OfferTools>>;

  // The operations whose tools every thread gets in full. The rest go by name until a search loads
  // them. Left out, every tool is sent in full.
  readonly loaded?: readonly string[];

  // The files a thread may open, for an operation that takes or returns one. Left out, the model
  // gets their bare IDs.
  readonly files?: Pick<ThreadFiles, 'readInfo'>;

  // What this surface's callers may wait for now. Left out, a trigger field shows only its shape.
  readonly triggers?: () => readonly TriggerListing[];

  // The marks of the items a result delivers, such as a skill a read returned, from the result's
  // value with full IDs. null for a distribution with nothing to mark.
  readonly collectResultMarks: ((operation: string, value: unknown) => readonly string[]) | null;
}

export type ValuePath = readonly (string | number)[];

export type SchemaNode = Readonly<Record<string, unknown>>;

// A value at a path that its schema node marks with a meaning.
export interface MeaningSlot {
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
