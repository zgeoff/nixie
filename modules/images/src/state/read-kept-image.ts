import type { ReadTx } from '@heynixie/kernel';
import type { ImageRefusal } from '../operations/constants.ts';
import type { ImageRow, ImagesScope } from '../types.ts';
import { readImageRow } from './read-image-row.ts';
import { toImageID } from './to-image-id.ts';

export type KeptImage =
  | { readonly kind: 'kept'; readonly row: ImageRow }
  | { readonly kind: 'refused'; readonly refusal: ImageRefusal };

// A picture that an operation can still use.
export async function readKeptImage(
  tx: Pick<ReadTx<ImagesScope>, 'db'>,
  imageID: string,
): Promise<KeptImage> {
  const row = await readImageRow(tx, imageID);

  if (row === null) {
    return { kind: 'refused', refusal: { kind: 'no-image', imageID: toImageID(imageID) } };
  }

  return row.is_forgotten === 1
    ? { kind: 'refused', refusal: { kind: 'forgotten', imageID: toImageID(imageID) } }
    : { kind: 'kept', row };
}
