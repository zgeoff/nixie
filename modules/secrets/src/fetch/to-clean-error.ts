import { SendRefusedError } from '@heynixie/kernel';
import { scrubText } from '../scrub/scrub-text.ts';
import type { ValueForm } from '../scrub/types.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';

// Keeps the name and the scrubbed message, and drops the cause, which may hold the value: a
// caller's abort reason reaches here too.
export function toCleanError(error: unknown, forms: readonly ValueForm[]): Error {
  // A refusal by the network, such as of a private address: the send must still hear that nothing
  // left.
  if (error instanceof SendRefusedError) {
    return new SecretRefusedError(scrubText(error.message, forms), {
      canClear: error.canClear,
      ...(error instanceof SecretRefusedError ? { why: error.why } : {}),
    });
  }

  if (!(error instanceof Error)) {
    return new Error(scrubText(String(error), forms));
  }

  const cleaned = new Error(scrubText(error.message, forms));

  cleaned.name = scrubText(error.name, forms);

  return cleaned;
}
