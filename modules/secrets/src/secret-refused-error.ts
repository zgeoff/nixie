import { SendRefusedError } from '@heynixie/kernel';

// ended: the provider ended the sign-in. missing: there is no value. renewal-failed: the provider gave
// no token, and may later. not-allowed: any other refusal.
type SecretRefusal = 'ended' | 'missing' | 'renewal-failed' | 'not-allowed';

export interface SecretRefusedOptions {
  // whether the same request may pass later, such as once a token service answers again
  readonly canClear?: boolean;

  // not-allowed when left out
  readonly why?: SecretRefusal;
}

// A use of a secret refused before anything left, or after a 401 that did nothing, or a reply refused
// on its way back. Its message never holds a secret value. In a send's attempt it ends the send as
// refused, never as unknown.
export class SecretRefusedError extends SendRefusedError {
  readonly why: SecretRefusal;

  constructor(reason: string, options: SecretRefusedOptions = {}) {
    super(reason, options);

    this.name = 'SecretRefusedError';
    this.why = options.why ?? 'not-allowed';
  }
}
