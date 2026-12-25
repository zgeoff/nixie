export interface PinnedBinary {
  readonly version: string;
  readonly url: string;
  readonly sha256: string;
}

// The line of a program in apps/backup-job/binaries.txt, or null when the file has none.
export function findPinnedBinary(text: string, name: string): PinnedBinary | null {
  const fields = text
    .split('\n')
    .map((line) => line.split(' '))
    .find((line) => line[0] === name);

  const [, version, url, sha256] = fields ?? [];

  return version === undefined || url === undefined || sha256 === undefined
    ? null
    : { version, url, sha256 };
}
