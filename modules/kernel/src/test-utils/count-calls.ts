import { readFileSync } from 'node:fs';

const LOOKS = 100;

// How many of the work's calls read or write outside this process, each time it runs. The engine reads
// its own memory use, from /proc/self/statm, on some runs of a build and on every run of a bigger one,
// so the least of many runs is taken, and a run's reads that are all as long as that file are left out.
export function countCalls(work: () => void): number {
  let ownReads = Infinity;

  for (let index = 0; index < LOOKS; index += 1) {
    ownReads = Math.min(ownReads, readLook(() => {}).reads);
  }

  let least = Infinity;

  for (let index = 0; index < LOOKS; index += 1) {
    least = Math.min(least, countWorkCalls(readLook(work), ownReads));

    // Both distributions check for files and children left open on a repeat build.
    if (index > 0 && least === 0) {
      break;
    }
  }

  return least;
}

// What Linux counted for this thread between two looks at its counts.
interface Look {
  readonly reads: number;
  readonly writes: number;
  readonly bytesRead: number;

  // how long the file of the memory use was before the work and after it: it grows with the memory
  readonly statmBytes: readonly [number, number];
}

function readLook(work: () => void): Look {
  const statmBefore = readStatmBytes();
  const before = readCounts();

  work();

  const after = readCounts();

  return {
    reads: after.reads - before.reads,
    writes: after.writes - before.writes,

    // the first look reads its own text after Linux has counted
    bytesRead: after.bytesRead - before.bytesRead - before.textBytes,
    statmBytes: [statmBefore, readStatmBytes()],
  };
}

function readStatmBytes(): number {
  return readFileSync('/proc/self/statm').length;
}

function readCounts() {
  const text = readFileSync('/proc/thread-self/io', 'utf8');
  const count = (name: string) => Number(new RegExp(`^${name}: (\\d+)$`, 'mu').exec(text)?.[1]);

  return {
    reads: count('syscr'),
    writes: count('syscw'),
    bytesRead: count('rchar'),
    textBytes: text.length,
  };
}

function countWorkCalls(look: Look, ownReads: number): number {
  const reads = look.reads - ownReads;
  const least = reads * Math.min(...look.statmBytes);
  const most = reads * Math.max(...look.statmBytes);
  const isEngine = look.bytesRead >= least && look.bytesRead <= most;

  return look.writes + (isEngine ? 0 : reads);
}
