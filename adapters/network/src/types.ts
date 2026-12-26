import type { PassNetwork } from '@heynixie/kernel';
import type { AddressSettings } from './address/create-address-rules.ts';

export interface NetworkOptions extends AddressSettings {
  readonly resolveHost: (host: string) => Promise<readonly string[]>;

  // The origins that the user runs on this machine, such as http://localhost:11434.
  readonly localOrigins: readonly string[];
}

// The certificate authority a test site signs with, or null for the system's own.
export interface Trust {
  readonly ca: string | null;
}

// The one way out of nixie. Every request and socket shows the pass of the work it is for.
export interface Network extends PassNetwork {
  // The secrets layer sends a secret over plain http only to these, or to a single private address.
  readonly localOrigins: ReadonlySet<string>;
}
