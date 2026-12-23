// The digest that a deployment's settings hold for a token, so a reader of the settings can't use it.
// It is a plain hash, because whoever makes the token has no key of nixie's.
export function digestFixedToken(token: string): string {
  return new Bun.CryptoHasher('sha256').update(token).digest('hex');
}
