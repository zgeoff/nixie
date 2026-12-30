import { z } from 'zod';
import type { AddedPrompt } from '../types.ts';

const OWN_PROMPTS = [
  'persona for who you are',
  "session for the conversation's own prompt",
  'instructions for guidance specific to one agent',
  'shared for the explanation every agent reads',
];

// The field that names a prompt, with what each prompt of this nixie is for, so the assistant reads
// and changes the right one.
export function buildPromptField(
  added: Readonly<Record<string, Pick<AddedPrompt, 'about'>>>,
): z.ZodString {
  const others = Object.entries(added).map(([name, prompt]) =>
    prompt.about === undefined ? name : `${name} for ${prompt.about}`,
  );

  return z
    .string()
    .describe(
      `The prompt: ${[...OWN_PROMPTS, ...others].join(', ')}, or another that instructions_list names.`,
    );
}
