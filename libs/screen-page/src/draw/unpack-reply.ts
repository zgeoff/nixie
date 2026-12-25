import { z } from 'zod';

// Why the program took nothing of a tarball. A stranger wrote what the tarball holds, so a reason
// repeats none of it.
export const unpackRefusal = z.enum([
  'too-big',
  'too-many-files',
  'not-a-tarball',
  'odd-entry',
  'odd-path',
  'repeated-path',
]);

export type UnpackRefusal = z.infer<typeof unpackRefusal>;

export const unpackReply = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unpacked') }),
  z.object({ kind: z.literal('refused'), reason: unpackRefusal }),
]);

export type UnpackReply = z.infer<typeof unpackReply>;
