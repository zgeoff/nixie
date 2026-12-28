import { RECORDING_LIMITS } from './constants.ts';

// The recording under a type that nixie takes, because nixie refuses any other before it reads the
// bytes. The type only gets the bytes read: nixie works out the real one from them. A file of
// another type, or one that holds a video, stays as it is, so nixie still refuses it.
export async function readSupportedRecording(file: File): Promise<File> {
  if (RECORDING_LIMITS.types.has(file.type)) {
    return file;
  }

  const type = findSupportedType(file);

  if (type === undefined) {
    return file;
  }

  const bytes = await file.arrayBuffer();

  return hasVideo(new Uint8Array(bytes))
    ? file
    : new File([file], file.name, { type, lastModified: file.lastModified });
}

// Other names that browsers give the types nixie takes. A browser can call an M4A or an Ogg recording
// a video.
const supportedTypes: ReadonlyMap<string, string> = new Map([
  ['audio/mp3', 'audio/mpeg'],
  ['audio/m4a', 'audio/mp4'],
  ['audio/x-m4a', 'audio/mp4'],
  ['video/mp4', 'audio/mp4'],
  ['audio/wave', 'audio/wav'],
  ['audio/vnd.wave', 'audio/wav'],
  ['audio/x-wav', 'audio/wav'],
  ['audio/x-flac', 'audio/flac'],
  ['audio/x-aac', 'audio/aac'],
  ['audio/vnd.dlna.adts', 'audio/aac'],
  ['application/ogg', 'audio/ogg'],
  ['video/ogg', 'audio/ogg'],
]);

const typesByEnding: ReadonlyMap<string, string> = new Map([
  ['mp3', 'audio/mpeg'],
  ['m4a', 'audio/mp4'],
  ['mp4', 'audio/mp4'],
  ['wav', 'audio/wav'],
  ['ogg', 'audio/ogg'],
  ['oga', 'audio/ogg'],
  ['flac', 'audio/flac'],
  ['aac', 'audio/aac'],
]);

function findSupportedType(file: File): string | undefined {
  if (file.type !== '' && file.type !== 'application/octet-stream') {
    return supportedTypes.get(file.type);
  }

  return typesByEnding.get(file.name.split('.').at(-1)?.toLowerCase() ?? '');
}

const handlerTag = new TextEncoder().encode('hdlr');
const videoTag = new TextEncoder().encode('vide');

const theoraTag = Uint8Array.of(0x80, ...new TextEncoder().encode('theora'));

// Whether an MP4 has a track of moving pictures, or an Ogg file has a Theora stream. Each MP4
// track's handler box gives its kind 12 bytes after the start of the box's own tag. A Theora stream
// opens with its own tag, and nixie refuses an Ogg file of any other kind of video from its bytes.
function hasVideo(bytes: Uint8Array): boolean {
  return (
    collectTagStarts(bytes, handlerTag).some((start) => hasTag(bytes, start + 12, videoTag)) ||
    collectTagStarts(bytes, theoraTag).length > 0
  );
}

function collectTagStarts(bytes: Uint8Array, tag: Uint8Array): number[] {
  const [first = 0] = tag;
  const starts: number[] = [];
  let at = bytes.indexOf(first);

  while (at !== -1) {
    if (hasTag(bytes, at, tag)) {
      starts.push(at);
    }

    at = bytes.indexOf(first, at + 1);
  }

  return starts;
}

function hasTag(bytes: Uint8Array, start: number, tag: Uint8Array): boolean {
  return tag.every((byte, index) => bytes[start + index] === byte);
}
