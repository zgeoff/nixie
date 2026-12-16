import type { JsonObject, JsonValue, Parsed } from '@heynixie/core';
import { match } from 'ts-pattern';
import { LINK_TYPES } from '../constants.ts';
import type { LinkTarget, LinkType, NoteContent, NotebookEvent } from '../types.ts';

// Checks one event's kind and payload against the public event shapes. The projection applies only
// what passes, and an importer can check what it builds before appending it.
export function parseNotebookEvent(kind: string, payload: JsonObject): Parsed<NotebookEvent> {
  return match(kind)
    .returnType<Parsed<NotebookEvent>>()
    .with('notebook.written', (named) => {
      const noteID = payload['noteID'];
      const shortID = payload['shortID'];

      if (!isID(noteID)) {
        return invalid(kind, 'noteID');
      }

      if (shortID !== null && !isID(shortID)) {
        return invalid(kind, 'shortID');
      }

      const content = parseContent(kind, payload);

      if (content.kind === 'invalid') {
        return content;
      }

      return {
        kind: 'valid',
        input: { kind: named, payload: { noteID, shortID, ...content.input } },
      };
    })
    .with('notebook.edited', (named) => {
      const version = payload['version'];

      if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 2) {
        return invalid(kind, 'version');
      }

      const content = parseContent(kind, payload);

      if (content.kind === 'invalid') {
        return content;
      }

      return { kind: 'valid', input: { kind: named, payload: { version, ...content.input } } };
    })
    .with('notebook.retired', (named) => ({ kind: 'valid', input: { kind: named, payload: {} } }))
    .with('notebook.linked', (named) => {
      const to = parseLinkTarget(payload['to']);
      const type = payload['type'];
      const reason = payload['reason'];

      if (to === undefined) {
        return invalid(kind, 'to');
      }

      if (!isLinkType(type)) {
        return invalid(kind, 'type');
      }

      if (reason !== null && typeof reason !== 'string') {
        return invalid(kind, 'reason');
      }

      return { kind: 'valid', input: { kind: named, payload: { to, type, reason } } };
    })
    .otherwise(() => ({ kind: 'invalid', issue: `${kind} is not a notebook event kind` }));
}

function isID(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function invalid(kind: string, field: string): { kind: 'invalid'; issue: string } {
  return { kind: 'invalid', issue: `${kind} needs a valid ${field}` };
}

function parseContent(kind: string, payload: JsonObject): Parsed<NoteContent> {
  const title = payload['title'];
  const body = payload['body'];
  const tags = payload['tags'];
  const isPrivate = payload['isPrivate'];

  if (typeof title !== 'string' || title.trim() === '') {
    return invalid(kind, 'title');
  }

  if (typeof body !== 'string') {
    return invalid(kind, 'body');
  }

  if (!isTagList(tags)) {
    return invalid(kind, 'tags');
  }

  if (typeof isPrivate !== 'boolean') {
    return invalid(kind, 'isPrivate');
  }

  return { kind: 'valid', input: { title, body, tags, isPrivate } };
}

function isTagList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((tag) => typeof tag === 'string' && tag !== '');
}

function parseLinkTarget(value: JsonValue | undefined): LinkTarget | undefined {
  if (!isJsonObject(value)) {
    return undefined;
  }

  const kind = value['kind'];

  if (kind === 'note' && isID(value['noteID'])) {
    return { kind, noteID: value['noteID'] };
  }

  if (kind === 'event' && isID(value['eventID'])) {
    return { kind, eventID: value['eventID'] };
  }

  return undefined;
}

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const LINK_TYPE_NAMES: readonly string[] = LINK_TYPES;

function isLinkType(value: unknown): value is LinkType {
  return typeof value === 'string' && LINK_TYPE_NAMES.includes(value);
}
