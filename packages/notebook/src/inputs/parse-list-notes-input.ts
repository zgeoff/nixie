import type { Parsed } from '@heynixie/core';
import { MAX_PAGE_SIZE } from '../constants.ts';
import type { ListNotesInput, PageCursor } from '../types.ts';

const LIST_FIELDS = new Set(['include', 'limit', 'after']);

export function parseListNotesInput(input: unknown): Parsed<ListNotesInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object, empty or with include, limit or after' };
  }

  const unknown = Object.keys(input).find((field) => !LIST_FIELDS.has(field));

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; list takes only include, limit and after`,
    };
  }

  const include = 'include' in input ? input.include : undefined;
  const limit = 'limit' in input ? input.limit : undefined;
  const after = 'after' in input ? parsePageCursor(input.after) : undefined;

  if (include !== undefined && include !== 'current' && include !== 'all') {
    return { kind: 'invalid', issue: "set include to 'current' or 'all'" };
  }

  if (
    limit !== undefined &&
    (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE)
  ) {
    return { kind: 'invalid', issue: `set limit to a whole number from 1 to ${MAX_PAGE_SIZE}` };
  }

  if (after === null) {
    return {
      kind: 'invalid',
      issue: 'set after to the editedAtMs and noteID of the last note on the page before',
    };
  }

  return {
    kind: 'valid',
    input: {
      ...(include === undefined ? {} : { include }),
      ...(typeof limit === 'number' ? { limit } : {}),
      ...(after === undefined ? {} : { after }),
    },
  };
}

// null for a value that is not a cursor.
function parsePageCursor(value: unknown): PageCursor | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  const editedAtMs = 'editedAtMs' in value ? value.editedAtMs : undefined;
  const noteID = 'noteID' in value ? value.noteID : undefined;

  if (
    Object.keys(value).length !== 2 ||
    typeof editedAtMs !== 'number' ||
    !Number.isInteger(editedAtMs) ||
    typeof noteID !== 'string' ||
    noteID === ''
  ) {
    return null;
  }

  return { editedAtMs, noteID };
}
