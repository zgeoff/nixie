// The containers' own types, which can hold a recording, and bytes of no stated type. WAV, FLAC, MP3
// and AAC have only audio types. A video type stays a video, though its sound track would read as a
// recording.
const OTHER_AUDIO_TYPES: ReadonlySet<string> = new Set([
  'application/ogg',
  'application/mp4',
  'application/octet-stream',
]);

// Whether bytes of this type may be a recording, so a reader of audio gives their type and length.
export function isAudioReadableType(mediaType: string): boolean {
  return mediaType.startsWith('audio/') || OTHER_AUDIO_TYPES.has(mediaType);
}
