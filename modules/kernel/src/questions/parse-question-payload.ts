import { parseStored } from '@heynixie/events';
import { z } from 'zod';

const payloads = {
  'kernel.question-raised': z.object({
    descriptionJSON: z.string().exactOptional(),
    reasonJSON: z.string().exactOptional(),
  }),
  'kernel.question-put-off': z.object({ note: z.string().exactOptional() }),
};

export type QuestionPayloads = {
  readonly [Kind in keyof typeof payloads]: z.output<(typeof payloads)[Kind]>;
};

const readers: { readonly [Kind in keyof QuestionPayloads]: z.ZodType<QuestionPayloads[Kind]> } =
  payloads;

// The one reader of the sealed payload of each question event that keeps one.
export function parseQuestionPayload<Kind extends keyof QuestionPayloads>(
  kind: Kind,
  payload: unknown,
): QuestionPayloads[Kind] {
  return parseStored(kind, readers[kind], payload);
}
