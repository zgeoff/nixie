import { z } from 'zod';

// The parts of the Gemini API's interactions call and of its Files API that nixie reads.

const blockSchema = z.object({ type: z.string(), text: z.string().optional() });
const stepSchema = z.object({ type: z.string(), content: z.array(blockSchema).optional() });
const tokensSchema = z.number().nonnegative().optional();
const errorBodySchema = z.object({ status: z.string().optional(), message: z.string().optional() });

const fileSchema = z.object({
  name: z.string().min(1),
  uri: z.string().min(1),
  state: z.string().optional(),
});

export const geminiAudioSchema = {
  interaction: z.object({
    status: z.string().optional(),
    steps: z.array(stepSchema).default([]),
    usage: z
      .object({
        total_input_tokens: tokensSchema,
        total_output_tokens: tokensSchema,
        total_thought_tokens: tokensSchema,
      })
      .optional(),
  }),
  upload: z.object({ file: fileSchema }),
  file: fileSchema,
  error: z.object({ error: errorBodySchema }),
};
