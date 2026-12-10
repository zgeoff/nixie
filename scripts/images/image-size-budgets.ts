import type { ImageName } from './image-names.ts';

// Each image's size budget in MiB: the size of the image when the budget was set, plus 15%,
// rounded up. A size is the compressed bytes in the image's registry manifest: its config and layers.
export const imageSizeBudgets: Record<ImageName, number> = {
  conversation: 270,
  fetch: 93,
  code: 329,
  computer: 568,
  render: 302,
  codex: 229,
  loop: 100,
  backup: 105,
  web: 94,
  nixie: 151,
};
