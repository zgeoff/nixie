import type { GrantRequest } from '../types';
import { buildLegacyHostHeldName } from './build-legacy-host-held-name';
import { buildSecretName } from './build-secret-name';

// The name a value the sandbox host holds keeps, since no value goes in, so a rotation replaces the
// value in place under the same name. Profiles with one credential, header and host share it.
export function buildHostHeldName(request: GrantRequest): string {
  return request.heldBy === 'profile'
    ? buildLegacyHostHeldName(request)
    : buildSecretName([request.credential, request.header, request.host]);
}
