export { ERASED_KIND } from './constants.ts';
export { isDamagedRecord } from './log/damaged-record-error.ts';
export { EVENTS_OWNER } from './log/events-owner.ts';
export { KEY_TABLES, LOG_SEQ } from './log/remove-keyless-content.ts';
export { readByChunk } from './log/read-by-chunk.ts';
export { openEventLog } from './open-event-log.ts';
export { createContentKey } from './crypto/create-content-key.ts';
export { sealBytes, unsealBytes } from './crypto/seal-bytes.ts';
export { openLocalKeyRing } from './crypto/open-local-key-ring.ts';
export { parseStored } from './stored/parse-stored.ts';
export { UnreadableEventError } from './stored/unreadable-event-error.ts';
export { buildOwnedProjections } from './projections/build-owned-projections.ts';
export type { EventLogOptions } from './open-event-log.ts';

export type {
  AppendDraft,
  AttachmentDraft,
  AttachmentInfo,
  AttachmentRead,
  CopyTrace,
  DerivedAttachments,
  DerivedDraft,
  DerivedRead,
  DerivedWrite,
  EraseQuotesResult,
  EraseResult,
  EraseTarget,
  ErasedPayload,
  Eraser,
  EventEnvelope,
  EventLog,
  EventQuery,
  IDSource,
  JsonObject,
  JsonValue,
  KeyRing,
  KeyRingCheck,
  MarkedProjection,
  MemoryProjection,
  MemoryReplay,
  OwnedProjections,
  PayloadRead,
  PayloadState,
  ProjectedEvent,
  Projection,
  ProjectionSync,
  ProjectionVersions,
  Reference,
  StoppedProjection,
  SubjectRef,
  SubjectState,
  TracedEvent,
  WhyErased,
} from './types.ts';
