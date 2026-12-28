import { basename, extname } from 'node:path';

interface Upload {
  readonly name: string;
  readonly mediaType: string;

  // in base64
  readonly bytes: string;
}

// The recordings that Bun gives a type nixie doesn't take, such as `audio/x-wav`. Bun gives an MP3 and
// an Ogg recording the right one.
const recordingTypes: ReadonlyMap<string, string> = new Map([
  ['.m4a', 'audio/mp4'],
  ['.mp4', 'audio/mp4'],
  ['.wav', 'audio/wav'],
  ['.flac', 'audio/flac'],
  ['.aac', 'audio/aac'],
]);

// The file under the type that the web client uploads it with. A file that the client leaves out, or
// sends as it is, keeps the type that Bun gives it, so nixie still refuses one it doesn't take.
export async function readUpload(path: string): Promise<Upload> {
  const file = Bun.file(path);

  const bytes = await file.bytes();

  const recordingType = recordingTypes.get(extname(path).toLowerCase());

  return {
    name: basename(path),
    mediaType: recordingType === undefined || hasVideo(bytes) ? file.type : recordingType,
    bytes: bytes.toBase64(),
  };
}

// Whether an MP4 has a track of moving pictures. nixie would take one with sound for a recording. Each
// track's handler box gives its kind 12 bytes after the start of the box's own tag.
function hasVideo(bytes: Uint8Array): boolean {
  return /hdlr[^]{8}vide/u.test(new TextDecoder('latin1').decode(bytes));
}
