import { readFileSync, readdirSync } from 'node:fs';

// What this thread and process hold outside, as Linux lists it: the open files and sockets, and the
// child processes.
export function readOutside() {
  return {
    open: readdirSync('/proc/self/fd').length,
    children: readFileSync('/proc/thread-self/children', 'utf8'),
  };
}
