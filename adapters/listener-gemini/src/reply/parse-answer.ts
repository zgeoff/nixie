import { z } from 'zod';
import { parseJSONText } from './parse-json-text.ts';

const block = z.object({ type: z.string(), text: z.string().optional() });
const step = z.object({ type: z.string(), content: z.array(block).optional() });
const interaction = z.object({ steps: z.array(step).default([]) });

// What the model said, which is empty when it said nothing, or null for a reply that nixie can't read.
export function parseAnswer(text: string): string | null {
  const parsed = interaction.safeParse(parseJSONText(text));

  if (!parsed.success) {
    return null;
  }

  return parsed.data.steps
    .filter((entry) => entry.type === 'model_output')
    .flatMap((entry) => entry.content ?? [])
    .filter((entry) => entry.type === 'text')
    .map((entry) => entry.text ?? '')
    .join('')
    .trim();
}
