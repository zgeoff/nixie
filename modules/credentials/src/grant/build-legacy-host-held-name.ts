import type { GrantRequest } from '../types';
import { buildSecretName } from './build-secret-name';

// The name that earlier releases gave a host-held secret: one per profile. A deployment staged
// under it keeps working.
export function buildLegacyHostHeldName(request: GrantRequest): string {
  return buildSecretName([request.profileID, request.header, request.host]);
}
