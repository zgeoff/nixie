// Gemini names an MP4 sound file M4A.
export function toGeminiMediaType(mediaType: string): string {
  return mediaType === 'audio/mp4' ? 'audio/m4a' : mediaType;
}
