import { PAGE_ERROR_CHARS } from '@heynixie/screen-page';
import type { DrawnError } from './constants.ts';

export interface PreviewErrors {
  // What is known before the picture is drawn.
  readonly known: readonly DrawnError[];

  // What the pages reported while they were drawn.
  readonly drawn: readonly DrawnError[];

  // The regions whose page is open on the screen.
  readonly openRegions: ReadonlySet<string>;
}

// The page that is open on the screen and the one in the drawing run the same code, so a fault shows in
// both. The open page tells of its own faults, and the drawing adds those of the pages that nobody has
// open.
export function collectPreviewErrors(errors: PreviewErrors): DrawnError[] {
  const added = errors.drawn.filter(
    (error) =>
      (error.region === null || !errors.openRegions.has(error.region)) &&
      !errors.known.some(
        (one) =>
          one.region === error.region && toComparable(one.message) === toComparable(error.message),
      ),
  );

  return [...errors.known, ...added];
}

// The screen cuts a long message, which the drawing sends whole. The lines after the first hold the
// addresses of the code, which differ between the two.
function toComparable(message: string): string {
  return message.slice(0, PAGE_ERROR_CHARS).split('\n', 1).join('');
}
