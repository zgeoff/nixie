import type { JsonObject } from '@heynixie/events';

// One coding task of v1 with the one session it worked with.
export interface V1Binding {
  readonly taskID: string;
  readonly adapter: string;

  // the outside service's own ID of the session
  readonly sessionID: string;
  readonly origin: 'started' | 'joined';

  // the place in the service's trail that the start or the join took
  readonly fromCursor: string;
  readonly unboundAtMs: number | null;
  readonly taskState: string;

  // the newest record that the task's own step took in
  readonly readCursor: number;

  // whether v1 stopped the session in the service
  readonly wasStopped: boolean;
}

export interface V1SessionName {
  readonly shortID: string;
  readonly adapter: string;
  readonly sessionID: string;
}

export interface V1CodingRecord {
  readonly sequence: number;
  readonly atMs: number;
  readonly kind: string;
  readonly thread: string | null;
  readonly payload: Readonly<Record<string, unknown>>;

  // the opened sealed part, or null when there is none, its key is gone or nothing reads it
  readonly fields: Readonly<Record<string, unknown>> | null;
  readonly isSealed: boolean;
}

export interface V1CodingSource {
  readonly bindings: readonly V1Binding[];
  readonly names: readonly V1SessionName[];
  readonly startCursorCount: number;

  // the place that v1 read each service's trail up to, by the service's name in v1
  readonly cursors: ReadonlyMap<string, string>;

  // oldest first: every record on a coding task's thread, the messages those tasks sent, and the
  // calls of the coding tools with their results and cards
  readonly records: readonly V1CodingRecord[];
}

// One event of the coding feature. told marks the event before it as told.
export type PlannedEvent =
  | {
      readonly type: 'event';
      readonly kind: string;
      readonly atMs: number;
      readonly by: 'assistant' | 'system';
      readonly clear: JsonObject;
      readonly payload: JsonObject;
    }
  | {
      readonly type: 'told';
      readonly atMs: number;
      readonly messageRef: string | null;
      readonly threadID: string | null;
    };

export interface PlannedSession {
  readonly adapter: string;
  readonly externalID: string;

  // the short ID that v1 gave it, or null when it has none
  readonly shortID: string | null;
  readonly isOpen: boolean;
  readonly events: readonly [PlannedEvent, ...PlannedEvent[]];

  // the v1 records that hold a copy of the session's words, oldest first
  readonly sequences: readonly number[];
}

export interface Refusal {
  readonly code: string;
  readonly detail: string;
}

export interface Excluded {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

export interface CodingPlan {
  readonly sessions: readonly PlannedSession[];
  readonly refusals: readonly Refusal[];
  readonly imported: { readonly bindings: number; readonly names: number };
  readonly excluded: readonly Excluded[];
}
