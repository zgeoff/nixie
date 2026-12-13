import { z } from 'zod';
import { sentSpanSchema } from '../span/span-schema';
import { threadSchema } from './thread-schema';

export const sendInputSchema = z
  .object({
    clientMessageId: z.uuid(),

    audio: z.array(z.file()).optional(),
    images: z.array(z.file()).optional(),
    spans: z.array(sentSpanSchema).max(100_000),
    text: z.string().max(100_000).describe('Leave blank only when sending an image or audio file.'),
    thread: threadSchema,

    timeZone: z.string().min(1).max(100).optional(),

    writtenAt: z.iso.datetime().optional(),
  })
  .refine(
    (message) =>
      message.text.trim() !== '' ||
      (message.images?.length ?? 0) > 0 ||
      (message.audio?.length ?? 0) > 0,
    { path: ['text'], message: 'Send text, an image or an audio file.' },
  );
