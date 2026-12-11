import { z } from 'zod';
import { sentSpanSchema } from '../span/span-schema';
import { threadSchema } from './thread-schema';

export const sendInputSchema = z.object({
  clientMessageId: z.uuid(),

  audio: z.array(z.file()).optional(),
  images: z.array(z.file()).optional(),
  spans: z.array(sentSpanSchema).max(100_000),
  text: z.string().min(1).max(100_000),
  thread: threadSchema,

  timeZone: z.string().min(1).max(100).optional(),

  writtenAt: z.iso.datetime().optional(),
});
