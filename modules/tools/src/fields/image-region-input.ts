import { z } from 'zod';

const edgeStart = z.number().min(0).lt(1);
const sideShare = z.number().gt(0).max(1);

// The part of a picture that a tool shows enlarged. Shares of the picture let the model point at a
// part without knowing the size in pixels.
export const imageRegionInput = z.strictObject({
  left: edgeStart.describe(
    "Where the part starts, as a share of the picture's width from its left edge, such as 0.25.",
  ),
  top: edgeStart.describe(
    "Where the part starts, as a share of the picture's height from its top edge, such as 0.1.",
  ),
  width: sideShare.describe(
    "How wide the part is, as a share of the picture's width, such as 0.3. The part stops at the " +
      "picture's edge.",
  ),
  height: sideShare.describe(
    "How tall the part is, as a share of the picture's height, such as 0.2. The part stops at " +
      "the picture's edge.",
  ),
});

export type ImageRegion = z.infer<typeof imageRegionInput>;
