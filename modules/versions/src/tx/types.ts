import type { EventEnvelope, JsonObject, PayloadOpened } from '@heynixie/kernel';
import type { z } from 'zod';
import type { Change, ChangeKind, CheckRefusal, Reference, TableNames } from '../types.ts';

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
  readonly references: readonly Reference[];
  readonly clear: JsonObject;
}

export interface VersionsWriter<Body> extends VersionsReader {
  readonly appendChange: (draft: ChangeDraft) => Promise<EventEnvelope>;
  readonly check: (change: Change<Body>) => Promise<CheckRefusal | null>;
}

export interface VersionsContext<Body> {
  readonly subjectType: `${string}.${string}`;
  readonly names: TableNames;
  readonly body: z.ZodType<Body>;
}
