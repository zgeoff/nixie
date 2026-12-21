import type { UploadRule } from '@heynixie/files';

const MIB = 1024 * 1024;

// What you may upload with one message: up to 4 pictures and 1 recording. A picture's type is read
// from its bytes.
export const NIXIE_UPLOADS: readonly UploadRule[] = [
  {
    types: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    maxBytes: 5 * MIB,
    maxPerMessage: 4,
  },
  {
    types: ['audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/ogg', 'audio/flac', 'audio/aac'],
    maxBytes: 50 * MIB,
    maxPerMessage: 1,
  },
];
