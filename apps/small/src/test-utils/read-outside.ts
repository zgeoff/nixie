import { readFileSync, readdirSync, readlinkSync } from 'node:fs';

const OPEN_FILES = '/proc/self/fd';

// What this thread and process hold outside, as Linux lists it: each open file and socket, and the
// child processes.
export function readOutside() {
  return {
    open: readdirSync(OPEN_FILES).flatMap((descriptor) => readOpenFile(descriptor)),
    children: readFileSync('/proc/thread-self/children', 'utf8'),
  };
}

// Nothing for a descriptor that closed since the list was read, as the list's own always has.
function readOpenFile(descriptor: string): readonly string[] {
  try {
    return [`${descriptor} ${readlinkSync(`${OPEN_FILES}/${descriptor}`)}`];
  } catch {
    return [];
  }
}
