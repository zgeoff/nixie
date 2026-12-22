import type { ImageName } from './image-names.ts';

// Each image's size budget in MiB: the size of the image when the budget was set, plus 15%,
// rounded up. A size is the compressed bytes in the image's registry manifest: its config and layers.
export const imageSizeBudgets: Record<ImageName, number> = {
  fetch: 128,
  code: 329,
  computer: 568,
  render: 302,
  loop: 128,
  backup: 140,
  web: 129,
  nixie: 187,
};
