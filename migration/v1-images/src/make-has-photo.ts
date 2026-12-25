import type { StagedImage, V1Image } from './types.ts';

// Whether an image counts as a photo of the user's: a photo does, and so does a drawing made from one,
// however far back. A picture that a code run wrote does unless the code run was given no file. An image that nothing says enough of counts as one too, because the mark makes
// nixie ask before the image leaves.
export function makeHasPhoto(
  images: readonly V1Image[],
  staged: ReadonlyMap<string, StagedImage>,
): (imageID: string) => boolean {
  const known = new Map<string, boolean>();

  // An image is made only from older ones, so each answer needs only those before it.
  for (const image of images) {
    known.set(image.imageID, hasPhoto(image, staged.get(image.imageID), known));
  }

  return (imageID) => known.get(imageID) ?? true;
}

function hasPhoto(
  image: V1Image,
  staged: StagedImage | undefined,
  known: ReadonlyMap<string, boolean>,
): boolean {
  if (image.source === 'photo' || staged?.kind !== 'present') {
    return true;
  }

  if (image.source === 'file') {
    return !staged.isFromCodeAlone;
  }

  if (staged.references === null) {
    return true;
  }

  const madeFrom = [...(image.parentID === null ? [] : [image.parentID]), ...staged.references];

  return madeFrom.some((imageID) => known.get(imageID) ?? true);
}
