import type { ContentSource } from '@heynixie/log/records';
import { wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';

const resultParts = {
  image: { schema: z.string(), source: 'owner_data' },
  from: { schema: z.string().nullable(), source: 'owner_data' },
  profile: { schema: z.string(), source: 'owner_data' },
  model: { schema: z.string(), source: 'owner_data' },
  size: { schema: z.string(), source: 'owner_data' },
  isShown: { schema: z.boolean(), source: 'owner_data' },
  roomLeft: { schema: wholeNumber(), source: 'owner_data' },
  name: { schema: z.string().nullable(), source: 'owner_data' },
  isPinned: { schema: z.boolean(), source: 'owner_data' },
  prompt: { schema: z.string().nullable(), source: 'untrusted' },
  refused: {
    schema: z.looseObject({}).describe('the code of the refusal and what to change'),
    source: 'untrusted',
  },
  profiles: {
    schema: z.array(z.strictObject({ profile: z.string(), model: z.string() })),
    source: 'owner_data',
  },
  images: {
    schema: z.array(z.looseObject({})),
    source: 'untrusted',
  },
  next: { schema: z.string().nullable(), source: 'owner_data' },
} as const satisfies Record<string, { readonly schema: z.ZodType; readonly source: ContentSource }>;

type ResultPart = keyof typeof resultParts;

export interface ImageToolOutput {
  readonly output: z.ZodType;
  readonly results: Readonly<Record<string, ContentSource>>;
}

// The output schema of a tool and the source of each field, from the fields it returns. A refusal
// can carry `refused` and `profiles` beside them.
export function buildImageOutput(parts: readonly ResultPart[]): ImageToolOutput {
  return {
    output: z.strictObject(
      Object.fromEntries(parts.map((part) => [part, resultParts[part].schema.exactOptional()])),
    ),
    results: Object.fromEntries(parts.map((part) => [part, resultParts[part].source])),
  };
}
