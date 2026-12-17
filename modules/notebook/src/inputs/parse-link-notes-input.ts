import type { Parsed } from '@heynixie/core';
import { LINK_TYPES, MAX_REASON_LENGTH } from '../constants.ts';
import type { LinkNotesInput, LinkTarget, LinkType } from '../types.ts';
import { parseNoteID } from './parse-note-id.ts';

const LINK_FIELDS = new Set(['fromNoteID', 'to', 'type', 'reason']);

export function parseLinkNotesInput(input: unknown): Parsed<LinkNotesInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object with fromNoteID, to and type' };
  }

  const unknown = Object.keys(input).find((field) => !LINK_FIELDS.has(field));

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; link takes only fromNoteID, to, type and reason`,
    };
  }

  const fromNoteID = parseNoteID(input, 'fromNoteID');

  if (fromNoteID.kind === 'invalid') {
    return fromNoteID;
  }

  const rawTo = 'to' in input ? input.to : undefined;
  const to = parseTarget(rawTo);

  if (to === undefined) {
    return {
      kind: 'invalid',
      issue: "set to to { kind: 'note', noteID } or { kind: 'event', eventID }",
    };
  }

  const type = 'type' in input ? input.type : undefined;

  if (!isLinkType(type)) {
    return { kind: 'invalid', issue: `set type to one of ${LINK_TYPES.join(', ')}` };
  }

  const reason = 'reason' in input ? input.reason : undefined;

  if (
    reason !== undefined &&
    (typeof reason !== 'string' || reason.trim() === '' || reason.length > MAX_REASON_LENGTH)
  ) {
    return {
      kind: 'invalid',
      issue: `set reason to 1 to ${MAX_REASON_LENGTH} characters, or leave it out`,
    };
  }

  return {
    kind: 'valid',
    input: {
      fromNoteID: fromNoteID.input,
      to,
      type,
      ...(typeof reason === 'string' ? { reason } : {}),
    },
  };
}

function parseTarget(value: unknown): LinkTarget | undefined {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    return undefined;
  }

  if (value.kind === 'note' && Object.keys(value).length === 2) {
    const noteID = parseNoteID(value);

    return noteID.kind === 'valid' ? { kind: 'note', noteID: noteID.input } : undefined;
  }

  if (
    value.kind === 'event' &&
    Object.keys(value).length === 2 &&
    'eventID' in value &&
    typeof value.eventID === 'string' &&
    value.eventID.trim() !== ''
  ) {
    return { kind: 'event', eventID: value.eventID.trim() };
  }

  return undefined;
}

const LINK_TYPE_NAMES: readonly unknown[] = LINK_TYPES;

function isLinkType(value: unknown): value is LinkType {
  return LINK_TYPE_NAMES.includes(value);
}
