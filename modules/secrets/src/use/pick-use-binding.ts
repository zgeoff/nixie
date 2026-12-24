import type { OutgoingRequest } from '../fetch/find-binding-refusal.ts';
import { findGrantRefusal } from '../fetch/find-grant-refusal.ts';
import { pickBinding } from '../fetch/pick-binding.ts';
import type { PickedBinding } from '../fetch/pick-binding.ts';
import type { SecretUse, WayOut } from './types.ts';

// The binding that the secret goes out by in the request, or why it may not. It is asked before the
// value is read, and the value is placed by that same binding.
export function pickUseBinding(
  use: Pick<SecretUse, 'grant' | 'sites'>,
  out: Pick<WayOut, 'mayGoPlain'>,
  request: OutgoingRequest,
): PickedBinding {
  const picked = pickBinding(use.sites, request);

  if (picked.kind === 'refused') {
    return picked;
  }

  if (request.url.protocol !== 'https:' && !out.mayGoPlain) {
    return {
      kind: 'refused',
      why: `a secret goes over plain http only to this machine or to one private address, and ${request.url.origin} is neither`,
    };
  }

  const refusal = use.grant === undefined ? null : findGrantRefusal(use.grant, request.url);

  return refusal === null ? picked : { kind: 'refused', why: refusal };
}
