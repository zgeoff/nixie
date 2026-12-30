import { z } from 'zod';
import type { AddedPrompt } from '../types.ts';

// The field that names a prompt, with what each prompt of this nixie is for, so the assistant reads
// and changes the right one.
export function buildPromptField(
  added: Readonly<Record<string, Pick<AddedPrompt, 'about'>>>,
  hasThreads = false,
): z.ZodString {
  const own = [
    'persona for who you are',
    ...(hasThreads ? [] : ["session for the conversation's own prompt"]),
    'instructions for guidance specific to one agent',
    'shared for the explanation every agent reads',
  ];

  const others = Object.entries(added).map(([name, prompt]) =>
    prompt.about === undefined ? name : `${name} for ${prompt.about}`,
  );

  return z
    .string()
    .describe(
      `The prompt: ${[...own, ...others].join(', ')}, or another that instructions_list names.`,
    );
}
