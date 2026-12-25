import { field } from '@heynixie/kernel';
import { z } from 'zod';

export const cutText = z.object({ text: field.outsideText(), isCut: z.boolean() });

// The end of a text, which says when nixie cut its start.
export function toCutText(text: string, limit: number): z.infer<typeof cutText> {
  return text.length <= limit
    ? { text, isCut: false }
    : { text: text.slice(text.length - limit), isCut: true };
}
