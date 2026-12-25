import { z } from 'zod';
import { MAX_LINK_CHARS } from '../constants.ts';

const link = z.url({ protocol: /^https?$/u }).max(MAX_LINK_CHARS);

// The program's first message. The text follows as a message of its own.
export const pageAnswerSchema = z.strictObject({ links: z.array(link), isCut: z.boolean() });

export type PageAnswer = z.infer<typeof pageAnswerSchema>;
