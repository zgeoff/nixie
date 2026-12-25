import { parseImage } from './parse-image.ts';

// An image as a deployment names it: <repository>:<version>@sha256:<digest>.
export function formatTaggedImage(ref: string, version: string): string {
  const image = parseImage(ref);

  return `${image.repository}:${version}@${image.digest}`;
}
