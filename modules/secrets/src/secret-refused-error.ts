import { SendRefusedError } from '@heynixie/kernel';

// ended: the provider ended the sign-in. missing: there is no value. renewal-failed: the provider gave
// no token, and may later. not-allowed: any other refusal.
type SecretRefusal = 'ended' | 'missing' | 'renewal-failed' | 'not-allowed';

export interface SecretRefusedOptions {
  // whether the same request may pass later, such as once a token service answers again
  readonly canClear?: boolean;

  // not-allowed when left out
  readonly why?: SecretRefusal;

  // for a request that the secret's sites don't reach, which a log may name
  readonly code?: 'OUTSIDE_SITES' | undefined;
}

// A use of a secret refused before anything left, or after a 401 that did nothing. A use that ends
// once its request may have left throws a plain SendRefusedError. Its message never holds a secret
// value.
export class SecretRefusedError extends SendRefusedError {
  readonly why: SecretRefusal;

  readonly code: 'OUTSIDE_SITES' | undefined;

  constructor(reason: string, options: SecretRefusedOptions = {}) {
    super(reason, { changed: 'nothing', canClear: options.canClear ?? false });

    this.name = 'SecretRefusedError';
    this.why = options.why ?? 'not-allowed';
    this.code = options.code;
  }
}
