// 32 random bytes in letters that an address takes as they are, for a state or a verifier.
export function createRandomText(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
}
