import { readFileSync } from 'node:fs';

// How many calls the work makes to read or write outside this process, each time it runs. Bun's
// engine adds reads of its own memory use, from /proc/self/statm, on most runs of a big build, so the
// least of many runs is the work's own.
export function countCalls(work: () => void): number {
  return readLeastCalls(work) - readLeastCalls(() => {});
}

const LOOKS = 100;

// The least that Linux counted for this thread, which holds what a look costs too.
function readLeastCalls(work: () => void): number {
  const counts = Array.from({ length: LOOKS }, () => {
    const before = readCallCount();

    work();

    return readCallCount() - before;
  });

  return Math.min(...counts);
}

function readCallCount(): number {
  const io = readFileSync('/proc/thread-self/io', 'utf8');
  const count = (name: string) => Number(new RegExp(`^${name}: (\\d+)$`, 'mu').exec(io)?.[1]);

  return count('syscr') + count('syscw');
}
