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

  const fields = parseFields(stored['fields']);

  return {
    clientActionID: stored['clientActionID'],
    operation: stored['operation'],
    text: stored['text'],
    pasted: parsePasted(stored['pasted']),
    about: parseAbout(stored['about']),
    ...(fields === undefined ? {} : { fields }),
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

function parseFields(value: unknown): UnsentMessage['fields'] {
  if (!isRecord(value)) {
    return undefined;
  }

  return Object.fromEntries(
    Object.entries(value).flatMap((entry) => {
      const [name, field] = entry;

      return typeof field === 'string' || (typeof field === 'number' && Number.isFinite(field))
        ? [[name, field] as const]
        : [];
    }),
  );
}

const pastedSources = ['pasted', 'dropped'] as const;

// A list that can't be read whole gives no spans, so all of the text counts as typed.
function parsePasted(value: unknown): UnsentMessage['pasted'] {
  const stored: unknown[] = Array.isArray(value) ? value : [];

  const spans = stored.flatMap((span) =>
    isRecord(span) &&
    isPlace(span['start']) &&
    isPlace(span['end']) &&
    isOneOf(span['source'], pastedSources)
      ? [{ start: span['start'], end: span['end'], source: span['source'] }]
      : [],
  );

  return spans.length === stored.length ? spans : [];
}

function isPlace(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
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
