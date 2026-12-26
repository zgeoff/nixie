import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { readPackages } from '../packages/read-packages.ts';
import type { ScreensRead } from '../types.ts';
import type { WidgetBody } from './constants.ts';
import { listWidgetProblems } from './list-widget-problems.ts';

// Why a revision can't go on a screen yet, as far as the store says it with no file opened, so a check
// can ask before anybody is asked.
export async function readKnownProblems(
  tx: ScreensRead,
  body: WidgetBody,
): Promise<readonly string[]> {
  const goneIDs = new Set<string>();

  for (const file of [...body.files, ...body.images]) {
    const isGone = await tx.readIsErased({ type: FILE_SUBJECT_TYPE, id: file.fileID });

    if (isGone) {
      goneIDs.add(file.fileID);
    }
  }

  const packages = await readPackages(tx, body.manifest.packages ?? []);

  return listWidgetProblems(body, { needs: body.needs, goneIDs, packages });
}
