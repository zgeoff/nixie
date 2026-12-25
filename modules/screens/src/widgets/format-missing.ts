// What to say of a file that one of the widget's files names, and that isn't there.
export function formatMissing(from: string, path: string): string {
  return `${from}: the widget has no file ${path}`;
}
