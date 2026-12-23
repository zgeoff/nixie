import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretRefusedOptions } from '../secret-refused-error.ts';
import type { SignInTrouble } from './types.ts';

interface GrantFailureOptions extends SecretRefusedOptions {
  readonly trouble: SignInTrouble['reason'];
}

// A renewal that brought no token while the sign-in still stands.
export class GrantFailureError extends SecretRefusedError {
  readonly trouble: SignInTrouble['reason'];

  constructor(reason: string, options: GrantFailureOptions) {
    super(reason, options);

    this.name = 'GrantFailureError';
    this.trouble = options.trouble;
  }
}
