import { createSealedOpener, readDeploymentKey } from '../source/create-sealed-opener.ts';
import type { SealedOpener } from '../source/create-sealed-opener.ts';

// An opener under a deployment key given as base64 text, which must decode to 32 bytes.
export async function createTestOpener(keyText: string): Promise<SealedOpener> {
  const key = await readDeploymentKey(keyText);

  if (key === null) {
    throw new Error('the test deployment key must be base64 of 32 bytes');
  }

  return createSealedOpener(key);
}
