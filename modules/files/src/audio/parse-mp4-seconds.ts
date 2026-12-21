// The length of an MP4 or M4A file with a sound track, from the movie header box inside its movie
// box.
export function parseMP4Seconds(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes.length < 16 || toTag(bytes, 4) !== 'ftyp') {
    return null;
  }

  const movie = findBox(view, { type: 'moov', start: 0, end: bytes.length });

  const header =
    movie === null ? null : findBox(view, { type: 'mvhd', start: movie.start, end: movie.end });

  // a movie with no sound track, such as a silent video, is no recording
  if (movie === null || header === null || !hasSoundTrack(view, movie)) {
    return null;
  }

  // the version byte comes first, and the shorter version's fields end at byte 20
  if (header.end - header.start < 20) {
    return null;
  }

  const isLong = view.getUint8(header.start) === 1;

  if (isLong && header.end - header.start < 32) {
    return null;
  }

  const timescale = view.getUint32(header.start + (isLong ? 20 : 12), false);

  const duration = isLong
    ? Number(view.getBigUint64(header.start + 24, false))
    : view.getUint32(header.start + 16, false);

  return timescale === 0 || duration === 0 ? null : duration / timescale;
}

function toTag(bytes: Uint8Array, offset: number): string {
  return String.fromCodePoint(...bytes.subarray(offset, offset + 4));
}

// a box of one type, looked for from start to end
interface Wanted {
  readonly type: string;
  readonly start: number;
  readonly end: number;
}

interface Box {
  // the first byte after the box's header
  readonly start: number;
  readonly end: number;
}

function findBox(view: DataView, wanted: Wanted): Box | null {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);

  let offset = wanted.start;

  while (offset + 8 <= wanted.end) {
    const declared = view.getUint32(offset, false);
    const type = toTag(bytes, offset + 4);
    const isLarge = declared === 1;

    if (isLarge && offset + 16 > wanted.end) {
      return null;
    }

    const size = isLarge ? Number(view.getBigUint64(offset + 8, false)) : declared;
    const headerSize = isLarge ? 16 : 8;
    const end = size === 0 ? wanted.end : offset + size;

    if (size !== 0 && size < headerSize) {
      return null;
    }

    if (type === wanted.type) {
      return { start: offset + headerSize, end: Math.min(end, wanted.end) };
    }

    offset = end;
  }

  return null;
}

// Each track's media box holds a handler box, whose type comes after a version, flags and 4 bytes
// of nothing.
function hasSoundTrack(view: DataView, movie: Box): boolean {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);

  let track = findBox(view, { type: 'trak', start: movie.start, end: movie.end });

  while (track !== null) {
    const media = findBox(view, { type: 'mdia', start: track.start, end: track.end });

    const handler =
      media === null ? null : findBox(view, { type: 'hdlr', start: media.start, end: media.end });

    const isSound =
      handler !== null &&
      handler.end - handler.start >= 12 &&
      toTag(bytes, handler.start + 8) === 'soun';

    if (isSound) {
      return true;
    }

    track = findBox(view, { type: 'trak', start: track.end, end: movie.end });
  }

  return false;
}
