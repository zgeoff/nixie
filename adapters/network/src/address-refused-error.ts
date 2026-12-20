import { SendRefusedError } from '@heynixie/kernel';

// A request refused before it connected to anything, so a send that meets it knows that nothing left.
export class AddressRefusedError extends SendRefusedError {
  constructor(reason: string) {
    super(reason);

    this.name = 'AddressRefusedError';
  }
}
