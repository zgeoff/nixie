// An image as a deployment names it: <repository>:<version>@sha256:<digest>. It throws for anything
// but <repository>@sha256:<digest>, where only the registry's host may hold a colon, for its port.
export function formatTaggedImage(ref: string, version: string): string {
  const image = parseImage(ref);

  return `${image.repository}:${version}@${image.digest}`;
}

export interface PushedImage {
  readonly repository: string;
  readonly digest: string;
}

export function parseImage(ref: string): PushedImage {
  const groups = /^(?<repository>(?:[^/@]+\/)*[^/@:]+)@(?<digest>sha256:[\da-f]{64})$/u.exec(
    ref,
  )?.groups;

  const repository = groups?.['repository'];
  const digest = groups?.['digest'];

  if (repository === undefined || digest === undefined) {
    throw new Error(`${ref} is not an image named <repository>@sha256:<digest>`);
  }

  return { repository, digest };
}
