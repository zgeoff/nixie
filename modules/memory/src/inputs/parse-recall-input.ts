import type { Parsed } from '@heynixie/core';
import {
  DEFAULT_RECALL_LIMIT,
  MAX_ID_LENGTH,
  MAX_NAMED_ITEMS,
  MAX_QUERY_LENGTH,
  MAX_RECALL_LIMIT,
  MEMORY_SUBJECTS,
} from '../constants.ts';
import type { MemorySubject, RecallInput } from '../types.ts';

const RECALL_FIELDS = new Set([
  'query',
  'items',
  'subjects',
  'includeRetired',
  'includeHistory',
  'limit',
]);

// With neither query nor items, recall lists the newest items.
export function parseRecallInput(input: unknown): Parsed<RecallInput> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { kind: 'invalid', issue: 'send an object, such as { query } or { items }' };
  }

  const unknown = Object.keys(input).find((field) => !RECALL_FIELDS.has(field));

  if (unknown !== undefined) {
    return {
      kind: 'invalid',
      issue: `remove ${unknown}; recall takes only ${[...RECALL_FIELDS].join(', ')}`,
    };
  }

  const query = 'query' in input ? input.query : undefined;
  const items = 'items' in input ? input.items : undefined;
  const subjects = 'subjects' in input ? input.subjects : undefined;
  const limit = 'limit' in input ? input.limit : DEFAULT_RECALL_LIMIT;

  if (query !== undefined && (typeof query !== 'string' || query.length > MAX_QUERY_LENGTH)) {
    return {
      kind: 'invalid',
      issue: `set query to text of at most ${MAX_QUERY_LENGTH} characters`,
    };
  }

  if (query !== undefined && items !== undefined) {
    return { kind: 'invalid', issue: 'send either query or items, not both' };
  }

  const namedItems = parseNamedItems(items);

  if (namedItems === null) {
    return {
      kind: 'invalid',
      issue: `set items to a list of at most ${MAX_NAMED_ITEMS} item IDs or short IDs`,
    };
  }

  const namedSubjects = parseSubjects(subjects);

  if (namedSubjects === null) {
    return { kind: 'invalid', issue: "set subjects to a list of 'owner', 'shared' and 'self'" };
  }

  if (
    typeof limit !== 'number' ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MAX_RECALL_LIMIT
  ) {
    return { kind: 'invalid', issue: `set limit to a whole number from 1 to ${MAX_RECALL_LIMIT}` };
  }

  const flags = parseFlags(input);

  if (flags === null) {
    return { kind: 'invalid', issue: 'set includeRetired and includeHistory to true or false' };
  }

  return {
    kind: 'valid',
    input: {
      ...(query === undefined || query.trim() === '' ? {} : { query: query.trim() }),
      ...(namedItems === undefined ? {} : { items: namedItems }),
      ...(namedSubjects === undefined ? {} : { subjects: namedSubjects }),
      ...flags,
      limit,
    },
  };
}

function parseNamedItems(value: unknown): readonly string[] | undefined | null {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_NAMED_ITEMS) {
    return null;
  }

  const items = value.filter(
    (item): item is string =>
      typeof item === 'string' && item !== '' && item.length <= MAX_ID_LENGTH,
  );

  return items.length === value.length ? [...new Set(items)] : null;
}

function parseSubjects(value: unknown): readonly MemorySubject[] | undefined | null {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }

  const subjects = MEMORY_SUBJECTS.filter((subject) => value.includes(subject));

  return subjects.length === new Set(value).size ? subjects : null;
}

function parseFlags(input: object): { includeRetired: boolean; includeHistory: boolean } | null {
  const includeRetired = 'includeRetired' in input ? input.includeRetired : false;
  const includeHistory = 'includeHistory' in input ? input.includeHistory : false;

  return typeof includeRetired === 'boolean' && typeof includeHistory === 'boolean'
    ? { includeRetired, includeHistory }
    : null;
}
