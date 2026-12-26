import type { AttachedFile } from './types.ts';

const pictureNames = /\.hei[cf]$/iu;
const recordingNames = /\.(?:mp3|m4a|mp4|wav|ogg|oga|flac|aac)$/iu;

// What the message box takes the file for, or null for one it leaves out. A phone can give a photo or a
// recording with no type, and a browser calls a recording in an MP4 a video, so the name counts too.
export function pickFileKind(file: Pick<File, 'name' | 'type'>): AttachedFile['kind'] | null {
  if (file.type.startsWith('image/') || pictureNames.test(file.name)) {
    return 'picture';
  }

  return file.type.startsWith('audio/') || recordingNames.test(file.name) ? 'recording' : null;
}
