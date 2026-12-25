import { ECDH } from 'node:crypto';

const AUTH_BYTES = 16;

// Whether nixie can encrypt with what a browser gave: a point on the curve, and a secret of 16 bytes.
export function isBrowserKey(p256dh: string, auth: string): boolean {
  return Buffer.from(auth, 'base64url').length === AUTH_BYTES && isCurvePoint(p256dh);
}

const POINT_BYTES = 65;

function isCurvePoint(text: string): boolean {
  const point = Buffer.from(text, 'base64url');

  if (point.length !== POINT_BYTES) {
    return false;
  }

  try {
    ECDH.convertKey(point, 'prime256v1');

    return true;
  } catch {
    return false;
  }
}
