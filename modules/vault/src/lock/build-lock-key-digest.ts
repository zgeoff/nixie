// The SHA-256 of a lock public key, as base64url. A challenge binds it in place of the key, so a
// call that answers the challenge is tied to one lock key pair.
export function buildLockKeyDigest(publicKey: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(publicKey).digest('base64url');
}
