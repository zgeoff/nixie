import { PICTURE_TYPES } from '../constants.ts';
import type { KeptFile, KeptFiles, UnshownReason } from '../state/types.ts';
import { formatClockDuration } from '../time/format-clock-duration.ts';
import { escapeAttribute } from './escape-attribute.ts';
import { toPicturePlace } from './to-picture-place.ts';
import type { RequestFiles } from './types.ts';

export interface FileMarker {
  // Where its picture stands, for the request that carries it.
  readonly place: string;
  readonly line: string;
}

export interface MarkedRecord {
  readonly eventID: string;

  // Random, and made with the record, so every request gives a marker the same ID.
  readonly blockID: string;
  readonly kept: KeptFiles;

  // Left out where nothing of the files was read, which shows each by its type alone.
  readonly request?: RequestFiles | undefined;
}

// One line for each file that came with a message, numbered by its kind, then one for each picture that
// a feature or a tool showed.
export function collectFileMarkers(record: MarkedRecord): readonly FileMarker[] {
  const counts = new Map<string, number>();

  const dropped = (record.kept.files ?? []).map((file, index) => {
    const place = toPicturePlace(record.eventID, 'files', index);
    const kind = pickKind(file);
    const count = (counts.get(kind) ?? 0) + 1;

    counts.set(kind, count);

    const attributes = [
      `id="${record.blockID}-${String(index + 1)}"`,
      `n="${String(count)}"`,
      ...collectFileAttributes(file, kind, place, record.request),
    ];

    return { place, line: `<${kind} ${attributes.join(' ')}/>` };
  });

  const shown = (record.kept.pictures ?? []).map((file, index) => {
    const place = toPicturePlace(record.eventID, 'pictures', index);

    const attributes = [
      `id="${record.blockID}-t${String(index + 1)}"`,
      ...collectFileAttributes(file, 'tool-image', place, record.request),
    ];

    return { place, line: `<tool-image ${attributes.join(' ')}/>` };
  });

  return [...dropped, ...shown];
}

type MarkerKind = 'dropped-image' | 'dropped-audio' | 'dropped-file' | 'tool-image';

function pickKind(file: KeptFile): MarkerKind {
  if (file.mediaType !== undefined && PICTURE_TYPES.has(file.mediaType)) {
    return 'dropped-image';
  }

  return file.mediaType?.startsWith('audio/') === true ? 'dropped-audio' : 'dropped-file';
}

function collectFileAttributes(
  file: KeptFile,
  kind: MarkerKind,
  place: string,
  request: RequestFiles | undefined,
): readonly string[] {
  const fact = request?.facts.get(file.fileID);
  const shortID = fact?.shortID ?? null;
  const name = fact?.name ?? null;
  const isPicture = kind === 'dropped-image' || kind === 'tool-image';
  const reason = pickUnshownText(file, isPicture, place, request);

  return [
    ...(shortID === null ? [] : [`file="${escapeAttribute(shortID)}"`]),
    ...(isPicture || name === null ? [] : [`name="${escapeAttribute(name)}"`]),
    ...(kind === 'dropped-audio' && file.durationMs !== undefined
      ? [`duration="${formatClockDuration(file.durationMs)}"`]
      : []),
    ...(kind === 'dropped-file' && file.mediaType !== undefined
      ? [`type="${escapeAttribute(file.mediaType)}"`]
      : []),
    ...(kind === 'dropped-file' && file.bytes !== undefined
      ? [`bytes="${String(file.bytes)}"`]
      : []),
    ...(reason === null ? [] : [`shown="no" reason="${reason}"`]),
  ];
}

const REASON_TEXTS: Readonly<Record<UnshownReason, string>> = {
  missing: 'gone',
  damaged: 'damaged',
  unreadable: 'unreadable',
  'too-big': 'too big',
};

// Why the model can't have the file at all, or null. A picture that a limit left out is still there to
// look at, so its marker says nothing of it.
function pickUnshownText(
  file: KeptFile,
  isPicture: boolean,
  place: string,
  request: RequestFiles | undefined,
): string | null {
  const read = request?.pictures.get(place);
  const gone = request?.facts.get(file.fileID)?.gone ?? null;
  const reason = file.unshown ?? gone ?? (read?.kind === 'unshown' ? read.reason : null);

  if (reason !== null) {
    return REASON_TEXTS[reason];
  }

  return isPicture && request?.seesPictures === false ? 'this model sees no pictures' : null;
}
