import type { HeldPackage } from '../packages/read-packages.ts';
import { PACKAGES } from './constants.ts';
import type { PageNeeds, WidgetBody } from './constants.ts';
import { formatMissing } from './format-missing.ts';

export interface HeldParts {
  // null when nobody read the files of the revision
  readonly needs: PageNeeds | null;

  // the widget's own files and pictures that no longer open
  readonly goneIDs: ReadonlySet<string>;

  // those that nixie holds, by their name and version
  readonly packages: ReadonlyMap<string, Pick<HeldPackage, 'paths'>>;
}

// Why a revision can't go on a screen yet, or an empty list.
export function listWidgetProblems(
  body: Pick<WidgetBody, 'manifest' | 'files' | 'images'>,
  held: HeldParts,
): readonly string[] {
  const lacking = (body.manifest.packages ?? [])
    .filter((spec) => !held.packages.has(spec))
    .map((spec) => `nixie doesn't have the package ${spec}. Add it first.`);

  const goneFiles = body.files
    .filter((file) => held.goneIDs.has(file.fileID))
    .map((file) => `The file ${file.path} is gone. Write it again, or remove it.`);

  const isPictureGone = body.images.some((image) => held.goneIDs.has(image.fileID));

  const packageFiles = [...held.packages].flatMap(([spec, one]) =>
    [...one.paths].map((path) => `${PACKAGES}${spec}/${path}`),
  );

  const opened = new Set(packageFiles);

  return [
    ...lacking,
    ...goneFiles,
    ...(isPictureGone ? ['A picture of the widget is gone. Take it out of images.'] : []),
    ...(held.needs?.problems ?? []),
    ...(held.needs?.packageFiles ?? [])
      .filter((file) => !opened.has(file.opened))
      .map((file) => formatMissing(file.from, file.path)),
  ];
}
