import { DRAW_ORIGIN, parsePackageBundle } from '@heynixie/screen-page';
import { readPackages } from '../packages/read-packages.ts';
import { pickMediaType } from '../project/pick-media-type.ts';
import { readFrameFile } from '../serve/read-frame-file.ts';
import type { FrameFileParts, PageSource } from '../serve/read-frame-file.ts';
import { PACKAGES, PICTURES } from '../widgets/constants.ts';
import { readRevision } from '../widgets/read-revision.ts';
import type { SceneFile } from './types.ts';

// Every file that the page of a widget may load, below its folder.
export async function readPageFiles(
  parts: FrameFileParts,
  source: PageSource,
  folder: string,
): Promise<readonly SceneFile[]> {
  const revision = await parts.read((tx) =>
    readRevision(tx, parts.screens.versions, source.widgetID, source.revision),
  );

  if (revision === null) {
    return [];
  }

  const paths = [
    ...revision.body.files.map((file) => file.path),
    ...revision.body.images.map((image) => `${PICTURES}${image.originalID}`),
  ];

  const files: SceneFile[] = [];

  for (const path of paths) {
    const answer = await readFrameFile(parts, source, path, DRAW_ORIGIN);

    if (answer !== null) {
      files.push({ path: `${folder}/${path}`, answer });
    }
  }

  const packages = await readPackageFiles(parts, revision.body.manifest.packages ?? [], folder);

  return [...files, ...packages];
}

async function readPackageFiles(
  parts: FrameFileParts,
  specs: readonly string[],
  folder: string,
): Promise<readonly SceneFile[]> {
  const held = await parts.read((tx) => readPackages(tx, specs));

  const files: SceneFile[] = [];

  for (const one of held.values()) {
    const bundle = await parts.screens.files.readOwn({ read: parts.read }, one.fileID);

    const inside = bundle.kind === 'read' ? (parsePackageBundle(bundle.bytes) ?? []) : [];

    files.push(
      ...inside.map((file) => ({
        path: `${folder}/${PACKAGES}${one.spec}/${file.path}`,
        answer: { body: file.bytes, mediaType: pickMediaType(file.path) },
      })),
    );
  }

  return files;
}
