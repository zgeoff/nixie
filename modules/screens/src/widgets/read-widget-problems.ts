import { readPackages } from '../packages/read-packages.ts';
import type { ProjectFileParts, ProjectReader } from '../project/read-project-file.ts';
import { PICTURES } from './constants.ts';
import type { WidgetBody } from './constants.ts';
import { listPageProblems } from './list-page-problems.ts';
import { readPageSource } from './read-page-source.ts';

// Why a revision can't go on a screen yet, or an empty list.
export async function readWidgetProblems(
  context: ProjectReader,
  parts: Pick<ProjectFileParts, 'files'>,
  body: WidgetBody,
): Promise<readonly string[]> {
  const specs = body.manifest.packages ?? [];

  const source = await readPageSource(context, parts, body);
  const packages = await context.read((tx) => readPackages(tx, specs));

  const lacking = specs
    .filter((spec) => !packages.has(spec))
    .map((spec) => `nixie doesn't have the package ${spec}. Add it first.`);

  const goneFiles = source.gone.map(
    (path) => `The file ${path} is gone. Write it again, or remove it.`,
  );

  const gonePictures: string[] = [];

  for (const image of body.images) {
    const read = await parts.files.readOwn(context, image.fileID);

    if (read.kind !== 'read') {
      gonePictures.push('A picture of the widget is gone. Take it out of images.');
    }
  }

  // a page may name a declared picture by its address too
  const pictures = body.images.map((image) => ({
    path: `${PICTURES}${image.originalID}`,
    text: null,
  }));

  return [
    ...lacking,
    ...goneFiles,
    ...new Set(gonePictures),
    ...(source.html === null
      ? listMissingPage(source.entry, source.gone)
      : listPageProblems({
          entry: source.entry,
          html: source.html,
          files: [...source.files, ...pictures],
          packages: new Map([...packages].map(([spec, held]) => [spec, held.paths])),
        })),
  ];
}

function listMissingPage(entry: string, gone: readonly string[]): readonly string[] {
  return gone.includes(entry) ? [] : [`The widget has no page at ${entry}.`];
}
