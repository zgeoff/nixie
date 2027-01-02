import type { ReactNode } from 'react';

// Whether a slot holds something to draw. A caller passes null or false for a part it leaves out, and
// a box round nothing would leave a gap.
export function isDrawn(part: ReactNode): boolean {
  return part !== undefined && part !== null && typeof part !== 'boolean' && part !== '';
}
