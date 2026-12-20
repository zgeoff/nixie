import type { AttachmentDraft, JsonObject, Reference, SubjectRef } from '@heynixie/events';
import type { Kysely } from 'kysely';

export type { Migration, Owner, ReadTransaction, Store, WriteTransaction } from '@heynixie/storage';

export type {
  DerivedAttachments,
  DerivedDraft,
  DerivedRead,
  DerivedWrite,
  EventEnvelope,
  EventLog,
  JsonObject,
  JsonValue,
  KeyRing,
  MemoryProjection,
  PayloadRead,
  ProjectedEvent,
  Projection,
  Reference,
  SubjectRef,
  SubjectState,
} from '@heynixie/events';

export type EventID = string;

type EventKind = string;

// What a feature appends: the kernel fills the event ID, the time, the actor and the short ID.
export interface NewEvent<Payload extends JsonObject = JsonObject> {
  readonly kind: EventKind;
  readonly subject: SubjectRef;
  readonly references?: readonly Reference[];
  readonly clear?: JsonObject;
  readonly payload?: Payload;
  readonly attachments?: readonly AttachmentDraft[];
}

export type PayloadOpened =
  | { readonly kind: 'present'; readonly payload: JsonObject }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

export type AttachmentOpened =
  | { readonly kind: 'present'; readonly bytes: Uint8Array }
  | { readonly kind: 'erased' }
  | { readonly kind: 'damaged'; readonly detail: string };

export type ReadDb<Tables> = Pick<Kysely<Tables>, 'selectFrom' | 'selectNoFrom' | 'fn'>;

export interface SearchDeclaration {
  readonly kind: EventKind;
  readonly textField: string;
  readonly index: 'keywords' | 'vectors' | 'both';
}
