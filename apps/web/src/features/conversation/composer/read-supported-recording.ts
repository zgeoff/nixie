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

  return hasVideoTrack(new Uint8Array(bytes))
    ? file
    : new File([file], file.name, { type, lastModified: file.lastModified });
}

// Other names that browsers give the types nixie takes. A browser can call an M4A a video.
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

// Whether an MP4 has a track of moving pictures. Each track's handler box gives its kind 12 bytes
// after the start of the box's own tag.
function hasVideoTrack(bytes: Uint8Array): boolean {
  const [first = 0] = handlerTag;
  let at = bytes.indexOf(first);

  while (at !== -1) {
    if (hasTag(bytes, at, handlerTag) && hasTag(bytes, at + 12, videoTag)) {
      return true;
    }

    at = bytes.indexOf(first, at + 1);
  }

  return false;
}

function hasTag(bytes: Uint8Array, start: number, tag: Uint8Array): boolean {
  return tag.every((byte, index) => bytes[start + index] === byte);
}
