import type { PinnedFile } from './read-model-faults.ts';

// Names the model by the checksums of its pinned files and the settings that shape a stored text's
// vectors, such as how it splits a long text, so a stored vector made any other way never passes for
// this one, and start can tell without loading the model.
export function buildEncoderID(pinned: readonly PinnedFile[], settings: string): string {
  const hasher = new Bun.CryptoHasher('sha256');

  hasher.update(`${settings}\n`);

  for (const pin of pinned) {
    hasher.update(`${pin.name} ${pin.sha256}\n`);
  }

  return `onnx-${hasher.digest('hex').slice(0, 16)}`;
}
