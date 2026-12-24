import type { ContactPlace } from '@heynixie/kernel';
import type { ServerAddress } from '../types.ts';

type ServerContact = string | { readonly origin: ContactPlace['origin']; readonly within: string };

// The place that each action, listing and sign-in of a server names to the rules.
export function toServerContact(address: ServerAddress): ServerContact {
  return address.within === null
    ? address.origin
    : { origin: address.origin, within: address.within };
}
