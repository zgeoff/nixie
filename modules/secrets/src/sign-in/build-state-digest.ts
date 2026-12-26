// What the store keeps of a state, so a copy of the store finishes no sign-in.
export function buildStateDigest(state: string): string {
  return new Bun.CryptoHasher('sha256').update(state).digest('hex');
}
