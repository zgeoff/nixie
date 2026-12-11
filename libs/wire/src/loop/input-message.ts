import { z } from 'zod';
import type { InputBlock } from './input-block';
import { inputBlockSchema } from './input-block';

// `call` is the place of its call among the calls of the nearest assistant message before it.
// `loads` names the deferred tools that the result makes callable from that message on.
export type InputMessage<Block = InputBlock> =
  | { role: 'user'; content: Block[] }
  | { role: 'result'; call: number; isError: boolean; content: Block[]; loads?: string[] };

export const resultMessageSchema = z.object({
  role: z.literal('result'),
  call: z.int().nonnegative(),
  isError: z.boolean(),
  content: inputBlockSchema.array(),
  loads: z.string().array().exactOptional(),
});

export const inputMessageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: inputBlockSchema.array() }),
  resultMessageSchema,
]) satisfies z.ZodType<InputMessage>;
