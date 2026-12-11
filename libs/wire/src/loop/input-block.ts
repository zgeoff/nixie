import { z } from 'zod';

// An image block names its bytes by their SHA-256, so the hash of an input covers the bytes. `bytes`
// is their count before base64, so an image limit counts an image without reading it.
export const inputBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({
    type: z.literal('image'),
    mediaType: z.string(),
    sha256: z.hash('sha256'),
    bytes: z.int().nonnegative(),
  }),
]);

export type InputBlock = z.output<typeof inputBlockSchema>;
