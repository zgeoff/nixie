import type { ImageName } from './image-names.ts';

// Each image's size budget in MiB: the size of the image when the budget was set, plus 15%,
// rounded up. A size is the compressed bytes in the image's registry manifest: its config and layers.
export const imageSizeBudgets: Record<ImageName, number> = {
  nixie: 168,
  code: 327,
  computer: 603,
  draw: 335,
  backup: 140,
};
