import { z } from 'zod';
import type { AnswerMessage } from './answer-message';
import { answerMessageSchema } from './answer-message';
import type { InputBlock } from './input-block';
import type { InputMessage } from './input-message';
import { inputMessageSchema } from './input-message';
import type { ToolDeclaration } from './tool-declaration';
import { toolDeclarationSchema } from './tool-declaration';

// `cacheKey` is the opening record's, which an adapter passes as the provider package's session ID.
export interface ModelInput<Block = InputBlock> {
  cacheKey: string;
  system: string;
  tools: ToolDeclaration[];
  messages: (InputMessage<Block> | AnswerMessage)[];
}

export const modelInputSchema = z.object({
  cacheKey: z.string(),
  system: z.string(),
  tools: toolDeclarationSchema.array(),
  messages: z.union([inputMessageSchema, answerMessageSchema]).array(),
}) satisfies z.ZodType<ModelInput>;
