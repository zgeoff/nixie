import { join } from 'node:path';

export interface PinnedFile {
  // the path in the model folder
  readonly name: string;
  readonly sha256: string;
}

// What is wrong with each pinned file in the folder: missing, or a SHA-256 that differs. Empty when
// every file matches.
export async function readModelFaults(
  modelDir: string,
  pinned: readonly PinnedFile[],
): Promise<readonly string[]> {
  const faults: string[] = [];

  for (const pin of pinned) {
    const source = Bun.file(join(modelDir, pin.name));

    const isPresent = await source.exists();

    if (!isPresent) {
      faults.push(`${pin.name} is missing`);
      continue;
    }

    const hasher = new Bun.CryptoHasher('sha256');

    for await (const chunk of source.stream()) {
      hasher.update(chunk);
    }

    const sha256 = hasher.digest('hex');

    if (sha256 !== pin.sha256) {
      faults.push(`${pin.name} has SHA-256 ${sha256}, not ${pin.sha256}`);
    }
  }

  return faults;
}
