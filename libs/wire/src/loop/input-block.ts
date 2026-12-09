import { z } from 'zod';

// An image block names its bytes by their SHA-256, so the hash of an input covers the bytes.
export const inputBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('image'), mediaType: z.string(), sha256: z.hash('sha256') }),
]);

export type InputBlock = z.output<typeof inputBlockSchema>;
