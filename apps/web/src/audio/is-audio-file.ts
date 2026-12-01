const audioExtensions = /\.(?:mp3|m4a|mp4|wav|ogg|oga|flac|aac)$/iu;

// A file counts as audio by its type, or by its name, because a browser gives an audio-only MP4 the
// type video/mp4 or none. The server reads the real type from the bytes.
export function isAudioFile(file: File): boolean {
  return file.type.startsWith('audio/') || audioExtensions.test(file.name);
}
