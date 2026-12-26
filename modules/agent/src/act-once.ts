import type { ActionResult } from '@heynixie/kernel';
import type { OverLimit } from '@heynixie/threads';
import type { ToolStep } from './types.ts';

// Acts under a key, which acts once. An action whose input reads differently after a restart, such as
// a time in a zone that changed, still counts as the one its key began.
export async function actOnce(
  step: Pick<ToolStep, 'act' | 'findAction'>,
  key: string,
  operation: string,
  input: unknown,
): Promise<ActionResult | OverLimit> {
  const result = await step.act(key, operation, input);

  if (result.kind !== 'diverged') {
    return result;
  }

  const began = await step.findAction(key, operation);

  return began ?? result;
}
