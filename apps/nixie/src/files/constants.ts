import type { UploadRule } from '@heynixie/files';

const MIB = 1024 * 1024;

// What you may upload with one message: up to 4 pictures and 1 recording of up to 20 minutes. A
// picture arrives as a phone took it and is stored shrunk, and a recording's type is read from its
// bytes.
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
