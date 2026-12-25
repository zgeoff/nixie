import { SendRefusedError } from '@heynixie/kernel';
import { SecretRefusedError } from '../secret-refused-error.ts';

// The error of a use that ended before anything left. What cut the use couldn't tell that, so its
// refusal says that something may have changed.
export function toUnsentError(error: unknown): unknown {
  return error instanceof SendRefusedError && error.changed === 'unknown'
    ? new SecretRefusedError(error.message)
    : error;
}
