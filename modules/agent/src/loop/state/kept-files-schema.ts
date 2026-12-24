import { z } from 'zod';

const pictureRegion = z.object({
  left: z.number(),
  top: z.number(),
  width: z.number(),
  height: z.number(),
});

const keptFile = z.object({
  fileID: z.string(),
  region: pictureRegion.exactOptional(),
  mediaType: z.string().exactOptional(),
  bytes: z.number().exactOptional(),
  durationMs: z.number().exactOptional(),
  unshown: z.enum(['missing', 'damaged', 'unreadable', 'too-big']).exactOptional(),
});

// The files that a message or a result brought, as its record keeps them, and as a message that a
// rebuilt transcript opens with does.
export const KEPT_FILES_SCHEMA = z.object({
  files: z.array(keptFile).exactOptional(),
  pictures: z.array(keptFile).exactOptional(),
});
