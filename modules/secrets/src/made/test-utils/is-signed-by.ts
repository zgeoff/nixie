import { createPublicKey, verify } from 'node:crypto';

const COORDINATE_BYTES = 32;

// Whether the raw P-256 point accepts the 64 raw bytes of an ES256 signature.
export function isSignedBy(publicKey: string, bytes: Uint8Array, signature: Uint8Array): boolean {
  // The first byte says that both coordinates follow.
  const coordinates = Buffer.from(publicKey, 'base64url').subarray(1);

  const key = createPublicKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: coordinates.subarray(0, COORDINATE_BYTES).toString('base64url'),
      y: coordinates.subarray(COORDINATE_BYTES).toString('base64url'),
    },
  });

  return verify('sha256', bytes, { key, dsaEncoding: 'ieee-p1363' }, signature);
}
