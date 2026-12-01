const audioExtensions = /\.(?:mp3|m4a|wav|ogg|oga|flac|aac)$/iu;

// A file counts as audio by its type, or by its name when the browser gives it no type. The server
// reads the real type from the bytes.
export function isAudioFile(file: File): boolean {
  return file.type.startsWith('audio/') || audioExtensions.test(file.name);
}
