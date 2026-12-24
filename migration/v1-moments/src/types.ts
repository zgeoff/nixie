import type { MomentBody } from '@heynixie/moments/import';

// The content of a v1 record as the staged history holds it: opened, or gone. unread stands for a
// record that the check, which opens nothing, has not read.
export type V1Content =
  | { readonly kind: 'open'; readonly fields: Readonly<Record<string, unknown>> }
  | { readonly kind: 'gone' }
  | { readonly kind: 'unread' };

export interface V1ThreadRecord {
  readonly sequence: number;
  readonly atMs: number;
  readonly kind: string;

  // null for a record that v1 kept on no thread, such as a change the user made.
  readonly thread: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly content: V1Content;

  // Where the conversation importer put the message, or null for a record that became no message.
  readonly messageSeq: number | null;

  // The record that it answers, as a result answers its call.
  readonly parent: number | null;

  // The record of the tool call that it is part of, or null for a record of none.
  readonly callSequence: number | null;
}

export interface V1Moment {
  readonly momentID: string;
  readonly shortID: string;
  readonly thread: string;
  readonly firstSequence: number;
  readonly lastSequence: number;
  readonly state: string;
}

interface V1MomentLink {
  readonly momentID: string;
  readonly itemID: string;
  readonly sequence: number;

  // Whether the memory arrived in v2.
  readonly isItemThere: boolean;
}

export interface V1MomentSource {
  readonly moments: readonly V1Moment[];

  // Each reflection's moment, the removed ones too.
  readonly reflectionMomentIDs: readonly string[];
  readonly links: readonly V1MomentLink[];

  // The records of the moments, oldest first.
  readonly changes: readonly V1ThreadRecord[];

  // The records inside any stretch that a moment has had, with those of the tool uses that began or
  // ended there, oldest first.
  readonly stretches: readonly V1ThreadRecord[];
}

export interface PlannedVersion {
  // The v1 record that made it.
  readonly sequence: number;
  readonly atMs: number;
  readonly isByUser: boolean;
  readonly body: MomentBody;
}

export interface PlannedToolUse {
  readonly seq: number;
  readonly position: number;
  readonly atMs: number;
  readonly name: string;
  readonly outcome: string | null;

  // The input as JSON text, and what came back. null when v1 no longer held it.
  readonly input: string | null;
  readonly result: string | null;
}

export interface PlannedChange {
  readonly sequence: number;
  readonly atMs: number;
  readonly isByUser: boolean;
}

interface PlannedLink extends PlannedChange {
  readonly itemID: string;
}

export interface PlannedMoment {
  readonly momentID: string;
  readonly shortID: string;
  readonly versions: readonly [PlannedVersion, ...PlannedVersion[]];
  readonly toolUses: readonly PlannedToolUse[];
  readonly links: readonly PlannedLink[];
  readonly retired: PlannedChange | null;

  // The messages of its stretch that no thread of v2 holds: what v1 said on a task's thread, or on a
  // phone call.
  readonly unseenMessages: number;

  // The links to a memory that didn't arrive, which are left out.
  readonly lostLinks: number;
}

export interface Refusal {
  readonly code: string;
  readonly detail: string;
}

export interface SkippedMoment {
  readonly momentID: string;
  readonly reason: string;
}

export interface MomentPlan {
  readonly moments: readonly PlannedMoment[];
  readonly skipped: readonly SkippedMoment[];
  readonly refusals: readonly Refusal[];
}
