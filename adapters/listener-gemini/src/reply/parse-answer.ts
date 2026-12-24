import { z } from 'zod';
import { parseJSONText } from './parse-json-text.ts';

const block = z.object({ type: z.string(), text: z.string().optional() });
const step = z.object({ type: z.string(), content: z.array(block).optional() });
const interaction = z.object({ steps: z.array(step) });

// What the model said, or null for a reply that holds nothing of the kind.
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

  return answer === '' ? null : answer;
}
