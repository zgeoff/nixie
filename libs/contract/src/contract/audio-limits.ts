export const audioLimits = {
  perMessage: 1,
  maxBytes: 50 * 1024 * 1024,
  maxSeconds: 20 * 60,
  mediaTypes: ['audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/ogg', 'audio/flac', 'audio/aac'],
} as const;
