import { z } from 'zod';
import { parseJSONText } from './parse-json-text.ts';

const errorBody = z.object({ error: z.object({ message: z.string() }) });
const BLOCKED_WORDS = /safety|blocked|prohibited|policy/iu;

// The status and Gemini's own words. Gemini wraps the error in an array for some requests.
export function describeErrorReply(status: number, text: string): string {
  const [body] = [parseJSONText(text)].flat();
  const parsed = errorBody.safeParse(body);
  const message = parsed.success ? parsed.data.error.message : 'no error detail';

  return status === 400 && BLOCKED_WORDS.test(message)
    ? `Gemini refused the audio: ${message}`
    : `Gemini answered ${String(status)}: ${message}`;
}
