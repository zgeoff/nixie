import { findBindingRefusal } from '../fetch/find-binding-refusal.ts';
import type { OutgoingRequest } from '../fetch/find-binding-refusal.ts';
import { findGrantRefusal } from '../fetch/find-grant-refusal.ts';
import type { SecretUse, WayOut } from './types.ts';

// Why the secret may not go out in the request, or null. It is asked before the value is read.
export function findUseRefusal(
  use: Pick<SecretUse, 'binding' | 'grant'>,
  out: Pick<WayOut, 'mayGoPlain'>,
  request: OutgoingRequest,
): string | null {
  const refusal = findBindingRefusal(use.binding, request);

  if (refusal !== null) {
    return refusal;
  }

  if (request.url.protocol !== 'https:' && !out.mayGoPlain) {
    return `a secret goes over plain http only to this machine or to one private address, and ${request.url.origin} is neither`;
  }

  return use.grant === undefined ? null : findGrantRefusal(use.grant, request.url);
}
