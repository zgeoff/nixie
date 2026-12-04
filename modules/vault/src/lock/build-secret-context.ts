// What the secret sealed under an entry's secret key is bound to
export function buildSecretContext(entryID: string): string {
  return `secret:${entryID}`;
}
