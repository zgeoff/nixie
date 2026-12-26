import { generateKeyPairSync } from 'node:crypto';

interface KeyPair {
  // The point of the public half as it stands uncompressed, in base64url. A browser takes this form
  // for web push.
  readonly publicKey: string;

  // PKCS #8, in base64url
  readonly privateKey: string;
}

const RAW_POINT_BYTES = 65;

// Makes a P-256 key pair that signs with ES256.
export function createKeyPair(): KeyPair {
  const pair = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });

  return {
    // The point is the end of its SPKI form.
    publicKey: pair.publicKey.subarray(-RAW_POINT_BYTES).toString('base64url'),
    privateKey: pair.privateKey.toString('base64url'),
  };
}
