import { SendRefusedError } from '@heynixie/kernel';

interface SecretRefusedOptions {
  // whether the same request may pass later, such as once a token service answers again
  readonly canClear?: boolean;
}

// A use of a secret refused before anything left, or a reply refused on its way back. Its message
// never holds a secret value. In a send's attempt it ends the send as refused, never as unknown.
export class SecretRefusedError extends SendRefusedError {
  constructor(reason: string, options: SecretRefusedOptions = {}) {
    super(reason, options);

    this.name = 'SecretRefusedError';
  }
}
