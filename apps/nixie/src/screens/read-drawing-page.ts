import { join } from 'node:path';
import type { DrawingPage } from '@heynixie/screens';
import type { MountedFiles } from '../start/types.ts';

// The folder of the web client's build that holds the page of previews.
const DRAWING_FOLDER = 'drawing';

// The page that draws previews from the build of the web client, or null when nixie serves no client or
// the build has no such page.
export async function readDrawingPage(
  readText: MountedFiles['readText'],
  webDir: string | null,
): Promise<DrawingPage | null> {
  if (webDir === null) {
    return null;
  }

  try {
    const [script, styles] = await Promise.all([
      readText(join(webDir, DRAWING_FOLDER, 'drawing.js')),
      readText(join(webDir, DRAWING_FOLDER, 'drawing.css')),
    ]);

    return { script, styles };
  } catch {
    return null;
  }
}
