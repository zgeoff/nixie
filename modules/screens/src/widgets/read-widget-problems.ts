import { readPackages } from '../packages/read-packages.ts';
import type { ProjectFileParts, ProjectReader } from '../project/read-project-file.ts';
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

  const pictures = body.images.map((image) => image.fileID);
  const gone: string[] = [];

  for (const fileID of pictures) {
    const read = await parts.files.readOwn(context, fileID);

    if (read.kind !== 'read') {
      gone.push('A picture of the widget is gone. Take it out of images.');
    }
  }

  const page =
    source.html === null
      ? [`The widget has no page at ${source.entry}.`]
      : listPageProblems({
          entry: source.entry,
          html: source.html,
          files: source.files,
          packages: new Map([...packages].map(([spec, held]) => [spec, held.paths])),
        });

  return [...lacking, ...new Set(gone), ...page];
}
