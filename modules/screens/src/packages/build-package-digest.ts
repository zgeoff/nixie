// Finds a package by its name and version. The hash and the paths of a public package stay in the clear
// beside it, and name the package as well as this does, so it needs no key.
export function buildPackageDigest(spec: string): string {
  return new Bun.CryptoHasher('sha256').update(`package:${spec}`).digest('hex');
}
