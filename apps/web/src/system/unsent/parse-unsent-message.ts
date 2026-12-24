import { isOneOf, isRecord } from '@zgeoff/std';
import type { UnsentMessage, UnsentRefusal } from './types.ts';

// The message a stored text holds, or null for a text that is none. A message needs its ID, its
// operation, its words, its session and its time.
export function parseUnsentMessage(text: string): UnsentMessage | null {
  const stored = parseJSON(text);

  if (
    !isRecord(stored) ||
    typeof stored['clientActionID'] !== 'string' ||
    typeof stored['operation'] !== 'string' ||
    typeof stored['text'] !== 'string' ||
    typeof stored['sessionID'] !== 'string' ||
    typeof stored['writtenAtMs'] !== 'number'
  ) {
    return null;
  }

  return {
    clientActionID: stored['clientActionID'],
    operation: stored['operation'],
    text: stored['text'],
    pasted: parsePasted(stored['pasted'], stored['text']),
    about: parseAbout(stored['about']),
    sessionID: stored['sessionID'],
    zone: pickText(stored['zone']) ?? 'UTC',
    writtenAtMs: stored['writtenAtMs'],
    filesID: pickText(stored['filesID']) ?? stored['clientActionID'],
    files: parseFiles(stored['files']),
    order: pickNumber(stored['order']) ?? 0,
    isChosen: stored['isChosen'] === true,
    failures: pickNumber(stored['failures']) ?? 0,
    retryAtMs: pickNumber(stored['retryAtMs']),
    refusal: parseRefusal(stored['refusal']),
    hasUploadedAgain: stored['hasUploadedAgain'] === true,
  };
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const pastedSources = ['pasted', 'dropped'] as const;

// A list that can't be read whole counts all the text as pasted, so no pasted part goes out as yours.
function parsePasted(value: unknown, text: string): UnsentMessage['pasted'] {
  const stored: unknown[] = Array.isArray(value) ? value : [value ?? []].flat();

  const spans = stored.flatMap((span) =>
    isRecord(span) &&
    typeof span['start'] === 'number' &&
    typeof span['end'] === 'number' &&
    isOneOf(span['source'], pastedSources)
      ? [{ start: span['start'], end: span['end'], source: span['source'] }]
      : [],
  );

  return spans.length === stored.length
    ? spans
    : [{ start: 0, end: text.length, source: 'pasted' }];
}

function parseAbout(value: unknown): UnsentMessage['about'] {
  return isRecord(value) && typeof value['type'] === 'string' && typeof value['id'] === 'string'
    ? { type: value['type'], id: value['id'] }
    : null;
}

function pickText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function parseFiles(value: unknown): UnsentMessage['files'] {
  return Array.isArray(value)
    ? value
        .filter((file) => isRecord(file))
        .map((file) => ({
          name: pickText(file['name']) ?? '',
          mediaType: pickText(file['mediaType']) ?? '',
          uploadedAs: pickText(file['uploadedAs']),
        }))
    : [];
}

function pickNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

const refusalKinds = ['refused', 'asked', 'maybe-sent', 'files-missing'] as const;

function parseRefusal(value: unknown): UnsentRefusal | null {
  if (!isRecord(value) || !isOneOf(value['kind'], refusalKinds)) {
    return null;
  }

  return { kind: value['kind'], reason: pickText(value['reason']) ?? '' };
}
