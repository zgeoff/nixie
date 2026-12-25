import { PICTURES } from '../widgets/constants.ts';
import type { WidgetImage } from '../widgets/constants.ts';

// Where a page at the entry's path finds each declared picture, by every ID that its script may ask for.
export function buildPicturePaths(
  images: readonly WidgetImage[],
  entry: string,
): Readonly<Record<string, string>> {
  const up = '../'.repeat(entry.split('/').length - 1);

  return Object.fromEntries(
    images.flatMap((image) => {
      const path = `${up}${PICTURES}${image.originalID}`;
      const names = [image.originalID, image.earlierID].filter((name) => name !== undefined);

      return names.map((name) => [name, path]);
    }),
  );
}
