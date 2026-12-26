import { refuse } from '@heynixie/kernel';
import { z } from 'zod';

const toolNames = z.array(z.string());

export const unknownToolsRefusal = z.object({
  kind: z.literal('unknown-tools'),
  unknown: toolNames,
  available: toolNames,
  sentence: z.string(),
});

// Refuses tools nobody has, and names the ones a task may have.
export function refuseUnknownTools(unknown: readonly string[], available: readonly string[]) {
  const refusal: z.infer<typeof unknownToolsRefusal> = {
    kind: 'unknown-tools',
    unknown: [...unknown],
    available: [...available],
    sentence: `A task can't use ${unknown.join(' or ')}. It can use: ${available.join(', ')}.`,
  };

  return refuse(refusal);
}
