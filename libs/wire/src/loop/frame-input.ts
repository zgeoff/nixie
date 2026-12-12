import { z } from 'zod';
import { imageMediaTypes } from '../utils/image-media-types';
import { answerMessageSchema } from './answer-message';
import type { ModelInput } from './model-input';
import { toolDeclarationSchema } from './tool-declaration';

// An image block carries its bytes in base64, where the stored input names them by their digest.
export const frameBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('image'), mediaType: z.enum(imageMediaTypes), data: z.base64() }),
]);

export type FrameBlock = z.output<typeof frameBlockSchema>;

export type FrameInput = ModelInput<FrameBlock>;

const frameMessageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: frameBlockSchema.array() }),
  z.object({
    role: z.literal('result'),
    call: z.int().nonnegative(),
    isError: z.boolean(),
    content: frameBlockSchema.array(),
    loads: z.string().array().exactOptional(),
  }),
]);

export const frameInputSchema = z.object({
  cacheKey: z.string(),
  system: z.string(),
  tools: toolDeclarationSchema.array(),
  messages: z.union([frameMessageSchema, answerMessageSchema]).array(),
}) satisfies z.ZodType<FrameInput>;
