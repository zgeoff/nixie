export function findPinnedDigest(ref: string): string | undefined {
  return /@(?<digest>sha256:[\da-f]{64})$/u.exec(ref)?.groups?.['digest'];
}
