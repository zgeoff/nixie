import { z } from 'zod';
import type { InputBlock } from './input-block';
import { inputBlockSchema } from './input-block';

// `call` is the place of its call among the calls of the nearest assistant message before it.
export type InputMessage<Block = InputBlock> =
  | { role: 'user'; content: Block[] }
  | { role: 'result'; call: number; isError: boolean; content: Block[] };

export const inputMessageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: inputBlockSchema.array() }),
  z.object({
    role: z.literal('result'),
    call: z.int().nonnegative(),
    isError: z.boolean(),
    content: inputBlockSchema.array(),
  }),
]) satisfies z.ZodType<InputMessage>;
