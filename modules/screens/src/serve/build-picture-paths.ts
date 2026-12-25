import { PICTURES } from '../widgets/constants.ts';
import type { WidgetImage } from '../widgets/constants.ts';

export interface NamedImage extends Pick<WidgetImage, 'originalID' | 'earlierID'> {
  // what the assistant calls the picture, or null
  readonly shortID: string | null;
}

// Where a page at the entry's path finds each declared picture, by every ID that its script may ask for.
export function buildPicturePaths(
  images: readonly NamedImage[],
  entry: string,
): Readonly<Record<string, string>> {
  const up = '../'.repeat(entry.split('/').length - 1);

  return Object.fromEntries(
    images.flatMap((image) => {
      const path = `${up}${PICTURES}${image.originalID}`;
      const names = [image.originalID, image.shortID, image.earlierID];

      return names.flatMap((name) =>
        name === null || name === undefined ? [] : [[name, path] as const],
      );
    }),
  );
}
