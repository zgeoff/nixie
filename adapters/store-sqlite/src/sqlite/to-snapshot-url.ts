import { pathToFileURL } from 'node:url';

// A normal read can create a log beside a closed snapshot. SQLite ignores any log in this mode.
export function toSnapshotURL(path: string): string {
  return `${pathToFileURL(path).href}?immutable=1`;
}
