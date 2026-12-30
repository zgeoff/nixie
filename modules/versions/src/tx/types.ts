import type { EventEnvelope, JsonObject, PayloadOpened } from '@heynixie/kernel';
import type { z } from 'zod';
import type { ChangeKind, TableNames } from '../types.ts';

export interface VersionsReader {
  readonly db: object;
  readonly readPayloads: (
    eventIDs: readonly string[],
  ) => Promise<ReadonlyMap<string, PayloadOpened>>;
}

export interface ChangeDraft {
  readonly change: ChangeKind;

  // null makes a new item
  readonly itemID: string | null;
  readonly version: number;
  readonly body: JsonObject | null;
  readonly flag: { readonly name: string; readonly on: boolean } | null;

  // the flags a new item starts with, set in the same change as its write
  readonly flags?: readonly string[];
  readonly undoes: string | null;
  readonly clear: JsonObject;
}

export interface VersionsWriter extends VersionsReader {
  readonly appendChange: (draft: ChangeDraft) => Promise<EventEnvelope>;
}

export interface VersionsContext<Body> {
  readonly subjectType: `${string}.${string}`;
  readonly names: TableNames;
  readonly body: z.ZodType<Body>;
}
