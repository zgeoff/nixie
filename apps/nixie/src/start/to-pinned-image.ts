import type { PinnedImage } from '@heynixie/sandbox-imp';

// The start of the digest goes in the name, so a sandbox of an older image counts as out of date and
// the service replaces it. 12 digits keep the longest name within the 31 characters impd takes. A
// reference with no digest keeps the bare name, and impd's runtime refuses it with its reason.
export function toPinnedImage(name: string, ref: string): PinnedImage {
  const start = /@sha256:(?<start>[\da-f]{12})/u.exec(ref)?.groups?.['start'];

  return { name: start === undefined ? name : `${name}-${start}`, ref };
}
