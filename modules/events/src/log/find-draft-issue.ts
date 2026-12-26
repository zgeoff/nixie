import type { AppendDraft, JsonObject, JsonValue, SubjectRef } from '../types.ts';

// The owner segment follows the feature name rule. Later segments may carry hyphens and
// underscores, such as an imported kind kept close to its source name.
const KIND_PATTERN = /^[a-z][a-z0-9]*(?:\.[a-z0-9_-]+)+$/u;

// A subject type is its owner's name and one segment, such as reminders.reminder.
const SUBJECT_TYPE_PATTERN = /^[a-z][a-z0-9]*\.[a-z0-9_-]+$/u;

// Returns what is wrong with a draft, or undefined when it can be written.
export function findDraftIssue(draft: AppendDraft): string | undefined {
  if (!isText(draft.eventID)) {
    return 'set eventID to a non-empty string';
  }

  if (!Number.isSafeInteger(draft.atMs)) {
    return 'set atMs to whole milliseconds since 1970-01-01T00:00Z';
  }

  if (!isText(draft.actorID)) {
    return 'set actorID to a non-empty string';
  }

  if (typeof draft.kind !== 'string' || !KIND_PATTERN.test(draft.kind)) {
    return `set kind to <owner>.<name>, matching ${KIND_PATTERN.source}`;
  }

  if (!isRef(draft.subject)) {
    return 'set subject to { type, id }, both non-empty strings';
  }

  const [owner] = draft.kind.split('.');

  if (
    !SUBJECT_TYPE_PATTERN.test(draft.subject.type) ||
    draft.subject.type.split('.')[0] !== owner
  ) {
    return `set subject.type to ${owner}.<name>: a kind may name only its own owner's subjects`;
  }

  if (draft.shortID !== undefined && draft.shortID !== null && !isText(draft.shortID)) {
    return 'set shortID to a non-empty string, or leave it out';
  }

  const references: unknown = draft.references ?? [];

  if (
    !Array.isArray(references) ||
    !Array.from(references, (reference: unknown) => reference).every((reference) =>
      isReference(reference),
    )
  ) {
    return 'give each reference a non-empty role and a target { type, id }';
  }

  if (!isJsonObject(draft.payload)) {
    return 'set payload to a plain JSON object';
  }

  if (draft.clear !== undefined && !isJsonObject(draft.clear)) {
    return 'set clear to a plain JSON object';
  }

  return findAttachmentIssue(draft);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isRef(value: unknown): value is SubjectRef {
  return isPlainObject(value) && isText(value['type']) && isText(value['id']);
}

export function isJsonObject(value: unknown): value is JsonObject {
  return isJsonValueWithin(value, new Set()) && isPlainObject(value);
}

// Objects and arrays may nest this deep, the outermost included. The check recurses, and so does
// JSON.stringify, so a deeper value would overflow the stack instead of being refused.
const MAX_JSON_DEPTH = 100;

// Tracks the objects and arrays above the value, because a value that contains itself has no JSON
// form and would recurse forever.
function isJsonValueWithin(value: unknown, ancestors: Set<unknown>): value is JsonValue {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return true;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value);
  }

  if (ancestors.has(value) || ancestors.size >= MAX_JSON_DEPTH) {
    return false;
  }

  const items = collectChildren(value);

  if (items === undefined) {
    return false;
  }

  ancestors.add(value);

  const valid = items.every((item) => isJsonValueWithin(item, ancestors));

  ancestors.delete(value);

  return valid;
}

function collectChildren(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) {
    return Array.from(value, (item: unknown) => item);
  }

  return isPlainObject(value) ? Object.values(value) : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

function isReference(value: unknown): boolean {
  return isPlainObject(value) && isText(value['role']) && isRef(value['target']);
}

function findAttachmentIssue(draft: AppendDraft): string | undefined {
  const attachmentIDs = new Set<string>();

  const attachments: unknown = draft.attachments ?? [];

  if (!Array.isArray(attachments)) {
    return 'give each attachment a non-empty attachmentID and its bytes as a Uint8Array';
  }

  for (const attachment of draft.attachments ?? []) {
    const value: unknown = attachment;

    if (
      !isPlainObject(value) ||
      !isText(attachment.attachmentID) ||
      !(attachment.bytes instanceof Uint8Array)
    ) {
      return 'give each attachment a non-empty attachmentID and its bytes as a Uint8Array';
    }

    if (attachmentIDs.has(attachment.attachmentID)) {
      return `attachment ${attachment.attachmentID} appears twice`;
    }

    attachmentIDs.add(attachment.attachmentID);
  }

  return undefined;
}
