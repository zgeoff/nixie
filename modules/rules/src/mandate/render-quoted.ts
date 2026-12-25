import { renderMisleadingMarks } from './render-misleading-marks.ts';

// A name in quotes that nothing in it can close, and that shows in the order it was written.
export function renderQuoted(name: string): string {
  return renderMisleadingMarks(JSON.stringify(name));
}
