import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Manifest } from '@heynixie/backup-set';
import invariant from 'tiny-invariant';

type Copy = Manifest['copies'][number];

// The size and checksum of one copy, once its bytes are on the disk.
export async function measureCopy(folder: string, name: Copy['name']): Promise<Copy> {
  const handle = await open(join(folder, name), 'r');

  try {
    await handle.sync();

    const hasher = new Bun.CryptoHasher('sha256');

    let bytes = 0;
    const stream = Readable.toWeb(handle.createReadStream({ autoClose: false }));

    for await (const chunk of stream) {
      invariant(chunk instanceof Uint8Array, 'a file with no encoding reads as bytes');

      hasher.update(chunk);

      bytes += chunk.byteLength;
    }

    return { name, bytes, sha256: hasher.digest('hex') };
  } finally {
    await handle.close();
  }
}
