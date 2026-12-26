import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Manifest } from '@heynixie/backup-set';
import type { WaitingSet } from './list-waiting-sets.ts';

export type CheckedSet =
  | { readonly kind: 'whole'; readonly manifest: Manifest }
  | { readonly kind: 'broken'; readonly failure: string };

// Reads both copies again, because the disk may have changed them since nixie wrote their checksums.
export async function readCheckedSet(waiting: WaitingSet): Promise<CheckedSet> {
  const manifest = waiting.manifest;
  const name = `set ${String(waiting.set)}`;

  if (manifest === null) {
    return {
      kind: 'broken',
      failure: `the manifest of ${name} is damaged, or in a format that this job doesn't know`,
    };
  }

  if (manifest.set !== waiting.set) {
    return { kind: 'broken', failure: `the manifest of ${name} names set ${String(manifest.set)}` };
  }

  for (const copy of manifest.copies) {
    const path = join(waiting.folder, copy.name);

    if (!existsSync(path)) {
      return { kind: 'broken', failure: `${copy.name} of ${name} is missing` };
    }

    const measured = await readDigest(path);

    if (measured.bytes !== copy.bytes || measured.sha256 !== copy.sha256) {
      return { kind: 'broken', failure: `${copy.name} of ${name} doesn't match its checksum` };
    }
  }

  return { kind: 'whole', manifest };
}

async function readDigest(
  path: string,
): Promise<{ readonly bytes: number; readonly sha256: string }> {
  const hasher = new Bun.CryptoHasher('sha256');

  let bytes = 0;

  for await (const chunk of createReadStream(path)) {
    const part: unknown = chunk;

    if (part instanceof Uint8Array) {
      hasher.update(part);

      bytes += part.byteLength;
    }
  }

  return { bytes, sha256: hasher.digest('hex') };
}
