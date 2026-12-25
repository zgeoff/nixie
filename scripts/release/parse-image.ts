export interface PushedImage {
  readonly repository: string;
  readonly digest: string;
}

// Splits an image named <repository>@sha256:<digest>, and throws for anything else. Only the
// registry's host may hold a colon, for its port.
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
