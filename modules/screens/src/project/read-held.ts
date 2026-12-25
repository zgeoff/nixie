import type { PrepareContext } from '@heynixie/kernel';
import type { ScreensScope } from '../types.ts';
import type { ProjectParts } from './types.ts';

// The bytes of a file that the widget holds already, or null when they are gone.
export async function readHeld(
  context: PrepareContext<ScreensScope>,
  parts: Pick<ProjectParts, 'files'>,
  fileID: string,
): Promise<Uint8Array | null> {
  const read = await parts.files.readOwn(context, fileID);

  return read.kind === 'read' ? read.bytes : null;
}
