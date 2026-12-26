import type { Impact } from '../types.ts';

export interface Destination {
  readonly kind: string;
  readonly id: string;
}

// Where a request goes: a scheme, a host and a port, such as https://api.post.example, with no path and
// no wildcard. within lets it be an address in that private range, such as 192.168.1.0/24, and no other.
export type Contact = string | { readonly origin: string; readonly within: string };

// A place a request may go to: https://shop.example, and the private range its address must be in, or
// null for a public one.
export interface ContactPlace {
  readonly origin: string;
  readonly within: string | null;
}

// An impact with its places worked out, as the policy judges it.
export interface JudgedImpact extends Omit<Impact, 'contacts'> {
  readonly contacts: readonly ContactPlace[] | 'any';
}
