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
      !errors.known.some((one) => one.region === error.region && one.message === error.message),
  );

  return [...errors.known, ...added];
}
