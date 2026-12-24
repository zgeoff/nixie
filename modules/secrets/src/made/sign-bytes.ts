import { sign } from 'node:crypto';

// Signs with ES256. The signature is the 64 raw bytes that a web token holds, never the DER form.
export function signBytes(privateKey: string, bytes: Uint8Array): Uint8Array {
  const signature = sign('sha256', bytes, {
    key: Buffer.from(privateKey, 'base64url'),
    format: 'der',
    type: 'pkcs8',
    dsaEncoding: 'ieee-p1363',
  });

  return new Uint8Array(signature);
}
