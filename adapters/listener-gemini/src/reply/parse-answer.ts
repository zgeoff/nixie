import { z } from 'zod';
import { parseJSONText } from './parse-json-text.ts';

const block = z.object({ type: z.string(), text: z.string().optional() });
const step = z.object({ type: z.string(), content: z.array(block).optional() });

const interaction = z.object({
  status: z.string().optional(),
  steps: z.array(step).default([]),
});

const CUT_NOTE =
  '[The answer was cut off here, at its length limit. Ask about a shorter part of the recording for the rest.]';

// What the model said, with a note when it was cut off. Empty when it said nothing, or null for a reply
// that nixie can't read.
export function parseAnswer(text: string): string | null {
  const parsed = interaction.safeParse(parseJSONText(text));

  if (!parsed.success) {
    return null;
  }

  const answer = parsed.data.steps
    .filter((entry) => entry.type === 'model_output')
    .flatMap((entry) => entry.content ?? [])
    .filter((entry) => entry.type === 'text')
    .map((entry) => entry.text ?? '')
    .join('')
    .trim();

  return parsed.data.status === 'incomplete' && answer !== '' ? `${answer}\n\n${CUT_NOTE}` : answer;
}
