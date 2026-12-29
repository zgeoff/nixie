import type { UploadRule } from '@heynixie/files';

const MIB = 1024 * 1024;

export const PICTURE_UPLOADS: UploadRule = {
  types: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  maxBytes: 25 * MIB,
  maxPerMessage: 4,
};

export const RECORDING_UPLOADS: UploadRule = {
  types: ['audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/ogg', 'audio/flac', 'audio/aac'],
  maxBytes: 50 * MIB,
  maxPerMessage: 1,
  maxDurationMs: 20 * 60 * 1000,
};

export const FILE_UPLOADS: UploadRule = {
  types: '*',
  maxBytes: 50 * MIB,
};
