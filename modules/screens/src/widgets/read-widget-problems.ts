import { readPackages } from '../packages/read-packages.ts';
import type { ProjectFileParts, ProjectReader } from '../project/read-project-file.ts';
import { buildPageNeeds } from './build-page-needs.ts';
import type { WidgetBody } from './constants.ts';
import { listWidgetProblems } from './list-widget-problems.ts';

// Why a revision can't go on a screen yet, or an empty list. It opens every file of the revision, so it
// also finds one whose bytes are lost.
export async function readWidgetProblems(
  context: ProjectReader,
  parts: Pick<ProjectFileParts, 'files'>,
  body: WidgetBody,
): Promise<readonly string[]> {
  const contents = new Map<string, Uint8Array>();
  const goneIDs = new Set<string>();

  for (const file of body.files) {
    const read = await parts.files.readOwn(context, file.fileID);

    if (read.kind === 'read') {
      contents.set(file.path, read.bytes);
    } else {
      goneIDs.add(file.fileID);
    }
  }

  for (const image of body.images) {
    const read = await parts.files.readOwn(context, image.fileID);

    if (read.kind !== 'read') {
      goneIDs.add(image.fileID);
    }
  }

  const packages = await context.read((tx) => readPackages(tx, body.manifest.packages ?? []));

  return listWidgetProblems(body, { needs: buildPageNeeds(body, contents), goneIDs, packages });
}
