import { toSettledResult } from '@zgeoff/std';
import type { PasskeyResponse, PromptEnd } from './types.ts';

// Opens one of the browser's passkey sheets. A browser that wants a press refuses with the same error
// as a person who cancels, so a refusal counts as a wanted press when no press was active.
export async function runPrompt(open: () => Promise<PasskeyResponse>): Promise<PromptEnd> {
  const wasPressed = globalThis.navigator.userActivation.isActive;

  const answered = await toSettledResult(open());

  if (answered.status === 'fulfilled') {
    return { kind: 'answered', response: answered.value };
  }

  const name = answered.reason instanceof Error ? answered.reason.name : '';

  if (name === 'NotAllowedError' && !wasPressed) {
    return { kind: 'needs-press' };
  }

  return { kind: name === 'NotAllowedError' || name === 'AbortError' ? 'cancelled' : 'failed' };
}
