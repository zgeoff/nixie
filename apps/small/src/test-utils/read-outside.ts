import { readFileSync, readdirSync } from 'node:fs';

// What this thread and process hold and have done outside, as Linux counts it: the calls that read
// or wrote, the open files and sockets, and the child processes.
export function readOutside() {
  const io = readFileSync('/proc/thread-self/io', 'utf8');
  const count = (name: string) => Number(new RegExp(`^${name}: (\\d+)$`, 'mu').exec(io)?.[1]);

  return {
    calls: count('syscr') + count('syscw'),
    open: readdirSync('/proc/self/fd').length,
    children: readFileSync('/proc/thread-self/children', 'utf8'),
  };
}
