import { PAGE_ERROR_CHARS } from '@heynixie/screen-page';
import type { DrawnError } from './constants.ts';

export interface PreviewErrors {
  // What is known before the picture is drawn.
  readonly known: readonly DrawnError[];

  // What the pages reported while they were drawn.
  readonly drawn: readonly DrawnError[];

  // The regions whose page is open on the screen in its published revision.
  readonly openRegions: ReadonlySet<string>;
}

// The open page and the drawn one run the same code, so a fault shows in both. An open page tells of its
// own faults, and the drawing adds those of a closed one. A fault that a closed page reported before
// takes the time of the drawing, because the page still has it.
export function collectPreviewErrors(errors: PreviewErrors): DrawnError[] {
  const found = errors.drawn.filter(
    (error) => error.region === null || !errors.openRegions.has(error.region),
  );

  const known = errors.known.map((one, index) => {
    const again = found.find((error) => isSameFault(error, one));

    return again === undefined ||
      errors.known.findLastIndex((other) => isSameFault(other, one)) !== index
      ? one
      : { ...one, atMs: again.atMs };
  });

  const added = found.filter((error) => !errors.known.some((one) => isSameFault(one, error)));

  return [...known, ...added];
}

function isSameFault(error: DrawnError, other: DrawnError): boolean {
  return (
    error.region === other.region && toComparable(error.message) === toComparable(other.message)
  );
}

// The screen cuts a long message, which the drawing sends whole. The lines after the first hold the
// addresses of the code, which differ between the two.
function toComparable(message: string): string {
  return message.slice(0, PAGE_ERROR_CHARS).split('\n', 1).join('');
}
