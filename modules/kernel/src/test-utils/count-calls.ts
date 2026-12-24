import { readFileSync } from 'node:fs';

// How many calls the work makes to read or write outside this process, each time it runs. Bun's
// engine adds reads of its own memory use, from /proc/self/statm, on most runs of a big build, so the
// least of many runs is the work's own.
export function countCalls(work: () => void): number {
  const own = readLeastCalls(() => {}, 0);

  return readLeastCalls(work, own) - own;
}

const MAX_LOOKS = 100;

// The least that Linux counted for this thread, which holds what a look costs too. No count is below
// the floor, so the looks end there.
function readLeastCalls(work: () => void, floor: number): number {
  let least = Infinity;

  for (let look = 0; look < MAX_LOOKS && least > floor; look += 1) {
    const before = readCallCount();

    work();

    least = Math.min(least, readCallCount() - before);
  }

  return least;
}

function readCallCount(): number {
  const io = readFileSync('/proc/thread-self/io', 'utf8');
  const count = (name: string) => Number(new RegExp(`^${name}: (\\d+)$`, 'mu').exec(io)?.[1]);

  return count('syscr') + count('syscw');
}
