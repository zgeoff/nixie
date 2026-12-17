import { readOptionalText } from '@zgeoff/std';
import type { Refused } from '../types';

export type DeploymentKeyRead =
  | { readonly kind: 'read'; readonly key: CryptoKey }
  | Refused<'key-missing'>;

// The file holds the deployment key as v1 keeps it: base64 of 32 random bytes.
export async function readDeploymentKey(keyFile: string): Promise<DeploymentKeyRead> {
  const text = await readOptionalText(keyFile);

  if (text === undefined) {
    return { kind: 'refused', code: 'key-missing', reason: `no deployment key file at ${keyFile}` };
  }

  if (!isKeyText(text.trim())) {
    return {
      kind: 'refused',
      code: 'key-missing',
      reason: `the file ${keyFile} does not hold base64 of a 32-byte deployment key`,
    };
  }

  const key = await crypto.subtle.importKey(
    'raw',
    Buffer.from(text.trim(), 'base64'),
    'AES-KW',
    false,
    ['wrapKey', 'unwrapKey'],
  );

  return { kind: 'read', key };
}

function isKeyText(text: string): boolean {
  return /^[A-Za-z0-9+/]{43}=$/u.test(text);
}
