import type { FileChooser } from 'playwright-core';
import { readFrameAddress } from '../page/read-frame-address.ts';
import { toOrigin } from '../page/to-origin.ts';
import { ACTION_LIMIT_MS } from './constants.ts';

export async function setChooserFiles(
  chooser: FileChooser,
  controlAddress: string,
  files: Parameters<FileChooser['setFiles']>[0],
): Promise<void> {
  const frame = await chooser.element().ownerFrame();

  const address = frame === null ? '' : await readFrameAddress(frame);
  const origin = toOrigin(address);

  if (origin === 'null' || origin !== toOrigin(controlAddress)) {
    throw new Error('the file chooser opened on a different site');
  }

  await chooser.setFiles(files, { timeout: ACTION_LIMIT_MS });
}
