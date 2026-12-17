import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

export async function readFileDigest(path: string): Promise<string> {
  const hash = createHash('sha256');
  const chunks: AsyncIterable<Buffer> = createReadStream(path);

  for await (const chunk of chunks) {
    hash.update(chunk);
  }

  return hash.digest('hex');
}
