import { PlaceRefusedError, SendRefusedError } from '@heynixie/kernel';
import { scrubText } from '../scrub/scrub-text.ts';
import type { ValueForm } from '../scrub/types.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';

// Keeps the name and the scrubbed message, and drops the cause, which may hold the value: a
// caller's abort reason reaches here too.
export function toCleanError(error: unknown, forms: readonly ValueForm[]): Error {
  // The network names the place it refused, so the refusal goes on as it is.
  if (error instanceof PlaceRefusedError) {
    return toCleanRefusal(error, forms);
  }

  if (error instanceof SendRefusedError && error.changed === 'unknown') {
    return new SendRefusedError(scrubText(error.message, forms), { changed: 'unknown' });
  }

  if (error instanceof SendRefusedError) {
    return new SecretRefusedError(scrubText(error.message, forms), {
      canClear: error.canClear,
      ...(error instanceof SecretRefusedError ? { why: error.why, code: error.code } : {}),
    });
  }

  if (!(error instanceof Error)) {
    return new Error(scrubText(String(error), forms));
  }

  const cleaned = new Error(scrubText(error.message, forms));

  cleaned.name = scrubText(error.name, forms);

  return cleaned;
}

function toCleanRefusal(error: PlaceRefusedError, forms: readonly ValueForm[]): PlaceRefusedError {
  const hasSecret = scrubText(error.message, forms) !== error.message;

  return hasSecret || error.cause !== undefined
    ? new PlaceRefusedError(scrubText(error.place, forms), 'the network refused it', {
        canClear: error.canClear,
      })
    : error;
}
