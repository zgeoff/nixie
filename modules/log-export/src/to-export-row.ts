import type { EventEnvelope, JsonObject, JsonValue, WhyErased } from '@heynixie/events';
import { scrubJSON } from '@heynixie/kernel';
import type { EXPORT_COLUMNS } from './constants.ts';
import type { ExportRules, ExportValue, LoggedEvent, PayloadStatus } from './types.ts';

export type ExportRow = Readonly<Record<(typeof EXPORT_COLUMNS)[number]['name'], ExportValue>> & {
  readonly payload_status: PayloadStatus;
};

// One event as the file holds it, with every known secret cut from its texts. An event whose payload
// is erased, damaged or a secret has a null payload, and says which.
export function toExportRow(event: LoggedEvent, rules: ExportRules): ExportRow {
  const outline = event.outline;
  const envelope = event.opened?.envelope ?? null;
  const content = pickContent(event, rules);
  const formatJSON = (value: JsonValue) => JSON.stringify(scrubJSON(value, rules.scrubText));

  return {
    seq: outline.seq,
    event_id: rules.scrubText(outline.eventID),
    at: formatTime(outline.atMs),
    kind: rules.scrubText(outline.kind),
    origin: outline.origin,
    actor_id: rules.scrubText(outline.actorID),
    subject_type: rules.scrubText(outline.subjectType),
    subject_id: rules.scrubText(outline.subjectID),
    short_id:
      envelope === null || envelope.shortID === null ? null : rules.scrubText(envelope.shortID),
    references: envelope === null ? null : formatJSON(toReferences(envelope)),
    clear: envelope === null ? null : formatJSON(envelope.clear),
    attachments: envelope === null ? null : formatJSON(toAttachments(envelope)),
    payload: content.payload === null ? null : formatJSON(content.payload),
    payload_status: content.status,
    erased_at: content.erasedAtMs === null ? null : formatTime(content.erasedAtMs),
    erased_by: content.erasedBy,
  };
}

interface Content {
  readonly status: PayloadStatus;
  readonly payload: JsonObject | null;
  readonly erasedAtMs: number | null;

  // null for an event that is not erased, and for one imported as already erased.
  readonly erasedBy: WhyErased | null;
}

function pickContent(event: LoggedEvent, rules: ExportRules): Content {
  const opened = event.opened;

  if (opened === null || opened.payload.kind === 'damaged' || opened.payload.kind === 'missing') {
    return { status: 'damaged', payload: null, erasedAtMs: null, erasedBy: null };
  }

  if (opened.payload.kind === 'erased') {
    return {
      status: 'erased',
      payload: null,
      erasedAtMs: opened.payload.erasedAtMs,
      erasedBy: opened.payload.why,
    };
  }

  if (rules.canHoldSecret(opened.envelope)) {
    return { status: 'withheld', payload: null, erasedAtMs: null, erasedBy: null };
  }

  return {
    status: 'present',
    payload: rules.toKeylessPayload(opened.envelope, opened.payload.payload),
    erasedAtMs: null,
    erasedBy: null,
  };
}

// null for a time past the last date, which only a damaged row holds.
function formatTime(atMs: number): string | null {
  const at = new Date(atMs);

  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

function toReferences(envelope: EventEnvelope): JsonValue {
  return envelope.references.map((reference) => ({
    role: reference.role,
    target: { type: reference.target.type, id: reference.target.id },
  }));
}

// An attachment's bytes stay out of the file.
function toAttachments(envelope: EventEnvelope): JsonValue {
  return envelope.attachments.map((attachment) => ({
    attachmentID: attachment.attachmentID,
    sizeBytes: attachment.sizeBytes,
  }));
}
