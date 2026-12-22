import { join } from 'node:path';

// The program that sends the model's requests, which each build of the command writes beside it.
export async function readGuestScript(): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = await Bun.file(join(import.meta.dir, 'model-guest.js')).arrayBuffer();

  return new Uint8Array(bytes);
}
