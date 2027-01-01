export { ERASED_KIND } from './constants.ts';
export { isDamagedRecord } from './log/damaged-record-error.ts';
export { EVENTS_OWNER } from './log/events-owner.ts';
export { KEY_TABLES, LOG_SEQ } from './constants.ts';
export { probeEvents } from './log/probe-events.ts';
export { readByChunk } from './log/read-by-chunk.ts';
export { readKeyRingCheck } from './log/read-key-ring-check.ts';
export { buildLogVersionReader } from './build-log-version-reader.ts';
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
  EventMigration,
  EventMigrationRefusal,
  EventQuery,
  IDSource,
  JsonObject,
  JsonValue,
  KeyRing,
  KeyRingCheck,
  MarkedProjection,
  MemoryProjection,
  MemoryReplay,
  OwnedEventMigrations,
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
  WhyErased,
} from './types.ts';
