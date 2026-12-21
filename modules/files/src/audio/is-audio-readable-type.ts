// Ogg's own type holds Opus and Vorbis recordings, and bytes of no stated type may be any recording.
// A video type stays a video, though its sound track would read as a recording.
const OTHER_AUDIO_TYPES: ReadonlySet<string> = new Set([
  'application/ogg',
  'application/octet-stream',
]);

// Whether bytes of this type may be a recording, so a reader of audio gives their type and length.
export function isAudioReadableType(mediaType: string): boolean {
  return mediaType.startsWith('audio/') || OTHER_AUDIO_TYPES.has(mediaType);
}
