import type { StepResult } from './start-moment-host.ts';

// The value of an action that went through. Any other end fails the test with what it was.
export function pickDone(result: StepResult | { readonly kind: string }): unknown {
  if (result.kind !== 'done' || !('value' in result)) {
    throw new Error(`the action ended ${JSON.stringify(result)}`);
  }

  return result.value;
}
