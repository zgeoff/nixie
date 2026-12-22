import type { EventEnvelope, EventLog, JsonObject, PayloadRead } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import type { z } from 'zod';
import type { exportRefusalSchema } from './export-refusal-schema.ts';

export type ExportValue = string | number | null;

export interface ExportColumn {
  readonly name: string;
  readonly type: 'integer' | 'text';
}

// One new file with one table. The first column is the table's primary key.
export interface ExportFile {
  readonly path: string;
  readonly table: string;
  readonly columns: readonly ExportColumn[];

  // Each row's values in the order of the columns. Reading them fails when the log can't be read.
  readonly rows: AsyncIterable<readonly ExportValue[]>;

  // Aborts when nixie stops, and then no file may stay.
  readonly signal: AbortSignal;
}

export type ExportRefusal = z.output<typeof exportRefusalSchema>;

export type ExportFileAnswer =
  // The remove takes the file away before it returns, and only while the path still holds that file.
  | { readonly kind: 'written'; readonly remove: () => void }
  | { readonly kind: 'refused'; readonly refusal: ExportRefusal };

// The store, and a reader of its whole log. A feature reads only its own events, so the
// distribution passes these in.
export interface LogSource {
  readonly store: Pick<Store, 'withReadTransaction'>;
  readonly log: Pick<EventLog, 'readEnvelopes' | 'readHeadSeq' | 'readPayloads'>;
}

export interface LogExportPorts {
  readonly source: LogSource;

  // Writes the file whole or not at all, and never over anything at the path.
  readonly writeFile: (file: ExportFile) => Promise<ExportFileAnswer>;
}

// What keeps every secret out of the file.
export interface ExportRules {
  // True when the event's payload holds a secret, and when nobody can tell.
  readonly canHoldSecret: (event: EventEnvelope) => boolean;

  // The payload without any key that opens something kept outside the log.
  readonly toKeylessPayload: (event: EventEnvelope, payload: JsonObject) => JsonObject;

  // Cuts each secret value nixie knows from a text.
  readonly scrubText: (text: string) => string;
}

export interface LogExportOptions extends ExportRules {
  // null for a plan that is only listed, or that installs, which exports nothing.
  readonly ports: LogExportPorts | null;
}

export type ErasedBy = 'forget' | 'expiry';

// The fields of an event's row that a damaged event still has.
export interface EventOutline {
  readonly seq: number;
  readonly eventID: string;
  readonly atMs: number;
  readonly kind: string;
  readonly origin: string;
  readonly actorID: string;
  readonly subjectType: string;
  readonly subjectID: string;
}

export interface LoggedEvent {
  readonly outline: EventOutline;

  // null when the envelope is damaged.
  readonly opened: {
    readonly envelope: EventEnvelope;
    readonly payload: PayloadRead;
  } | null;

  // null for an event that is not erased, and when the log doesn't say what erased it.
  readonly erasedBy: ErasedBy | null;
}

export type PayloadStatus = 'present' | 'erased' | 'withheld' | 'damaged';

export interface ExportCounts {
  readonly events: number;

  // Events whose payload was erased or is damaged.
  readonly gaps: number;

  // Events whose payload holds a secret, or may hold one.
  readonly withheld: number;
}
