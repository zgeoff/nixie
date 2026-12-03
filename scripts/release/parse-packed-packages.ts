export interface PackedPackage {
  readonly name: string;
  readonly file: string;
  readonly sha256: string;
}

// Reads the list that the pack job gives the publish job: each package's name, its tarball's file
// name and the tarball's sha256. A list that holds anything else is a fault of the workflow.
export function parsePackedPackages(text: string): readonly PackedPackage[] {
  const parsed: unknown = JSON.parse(text);

  if (!Array.isArray(parsed)) {
    throw new TypeError('the packed packages are not a list');
  }

  return parsed.map((entry: unknown) => {
    const name = isRecord(entry) ? entry['name'] : undefined;
    const file = isRecord(entry) ? entry['file'] : undefined;
    const sha256 = isRecord(entry) ? entry['sha256'] : undefined;

    if (
      typeof name !== 'string' ||
      typeof file !== 'string' ||
      typeof sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/u.test(sha256) ||
      file.includes('/')
    ) {
      throw new TypeError('a packed package needs a name, a tarball file name and a sha256');
    }

    return { name, file, sha256 };
  });
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}
