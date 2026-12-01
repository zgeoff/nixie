import type { GrantRequest } from '../types';
import { modelSecretNameLength, modelSecretPrefix } from './constants';

// A value nixie holds goes into a keyed digest, because the broker keeps a granted secret under its
// name and nixie cannot replace its value: a rotation gives a new name.
export async function readHeldName(
  request: GrantRequest,
  value: string,
  fingerprintKey: CryptoKey,
): Promise<string> {
  const parts = [request.profileID, request.header, request.host, value].join('\n');

  const signature = await crypto.subtle.sign(
    'HMAC',
    fingerprintKey,
    new TextEncoder().encode(parts),
  );

  const digest = Buffer.from(signature).toString('hex');

  return `${modelSecretPrefix}${digest.slice(0, modelSecretNameLength - modelSecretPrefix.length)}`;
}
