import { buildFailure } from '../build-failure.ts';
import type { StandInRequest } from '../types.ts';
import { getFiles } from './get-files.ts';
import { toFileJSON } from './to-file-json.ts';
import type { DriveState, StoredFile } from './types.ts';

// The files that match a query, in pages. Like Google, it finds a name by its start and content by a
// whole word, reads any corpus but allDrives as your own files, and refuses to order a search of the
// content.
export function listFiles(state: DriveState, request: StandInRequest): Response {
  const query = request.query.get('q') ?? '';
  const isOrdered = request.query.has('orderBy');

  if (isOrdered && query.includes('fullText')) {
    return buildFailure(400, 'badRequest');
  }

  const page = Number(request.query.get('pageToken')?.replace('page-', '') ?? 0);
  const empty = state.settings.emptyPages;

  if (page < empty) {
    return Response.json({ files: [], nextPageToken: `page-${String(page + 1)}` });
  }

  const size = Number(request.query.get('pageSize') ?? 100);
  const start = (page - empty) * size;
  const reachesDrives = request.query.get('corpora') === 'allDrives';

  const matching = [...getFiles(state, request.account ?? '').values()].filter(
    (file) => (file.driveID === null || reachesDrives) && isMatch(file, query),
  );

  const found = isOrdered
    ? matching.toSorted((left, right) => right.modifiedTime.localeCompare(left.modifiedTime))
    : matching;

  const fields = /files\((?<fields>.*)\)/u.exec(request.query.get('fields') ?? '')?.groups?.[
    'fields'
  ];

  return Response.json({
    files: found.slice(start, start + size).map((file) => toFileJSON(file, fields ?? null)),
    ...(start + size < found.length ? { nextPageToken: `page-${String(page + 1)}` } : {}),
  });
}

function isMatch(file: StoredFile, query: string): boolean {
  const folder = findQuoted(query, /'(?<text>(?:\\.|[^'\\])*)' in parents/u);
  const name = findQuoted(query, /name contains '(?<text>(?:\\.|[^'\\])*)'/u);
  const words = findQuoted(query, /fullText contains '(?<text>(?:\\.|[^'\\])*)'/u);
  const property = /key='(?<key>[^']+)' and value='(?<value>[^']+)'/u.exec(query)?.groups;

  return (
    !(query.includes('trashed = false') && file.isTrashed) &&
    (folder === null || file.parent === folder) &&
    (property === undefined ||
      file.appProperties[property['key'] ?? ''] === (property['value'] ?? '')) &&
    ((name === null && words === null) || isNamed(file, name ?? '') || hasWords(file, words ?? ''))
  );
}

function findQuoted(query: string, pattern: RegExp): string | null {
  const text = pattern.exec(query)?.groups?.['text'];

  return text === undefined ? null : text.replaceAll(/\\(?<char>.)/gu, '$<char>');
}

function isNamed(file: StoredFile, start: string): boolean {
  return file.name.toLowerCase().startsWith(start.toLowerCase());
}

function hasWords(file: StoredFile, words: string): boolean {
  const held = new Set(toWords(`${file.name} ${new TextDecoder().decode(file.bytes)}`));

  return toWords(words).every((word) => held.has(word));
}

function toWords(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
