import type { Draft } from './types.ts';

export const EMPTY_DRAFT: Draft = { text: '', spans: [], files: [] };
const MIB = 1024 * 1024;

export const FILE_MAX_BYTES = 50 * MIB;

// What nixie takes with one message.
export const PICTURE_LIMITS = {
  count: 4,
  bytes: 25 * MIB,
  types: new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
} as const;

export const RECORDING_LIMITS = {
  count: 1,
  types: new Set(['audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/ogg', 'audio/flac', 'audio/aac']),
} as const;
