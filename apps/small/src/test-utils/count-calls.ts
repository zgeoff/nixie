import { readFileSync } from 'node:fs';

const LOOKS = 5;

// How many calls the work makes to read or write outside this process.
export function countCalls(work: () => void): number {
  const looks = Array.from({ length: LOOKS }, () => measureCalls(() => {}));

  // What one look costs. A read by the engine can only add to it.
  const look = looks.reduce((least, next) => (next.calls < least.calls ? next : least));
  const total = measureCalls(work);
  const calls = total.calls - look.calls;

  // Bun's engine reads its memory use from this file now and then, and sometimes more than once,
  // whatever the work does.
  const engineBytes = readFileSync('/proc/self/statm').length;
  const isEngineAlone = total.bytes - look.bytes === calls * engineBytes;

  return isEngineAlone ? 0 : calls;
}

// Linux's count for this thread, which holds the cost of looking too.
function measureCalls(work: () => void) {
  const before = readCounts();

  work();

  const after = readCounts();

  return { calls: after.calls - before.calls, bytes: after.bytes - before.bytes };
}

function readCounts() {
  const io = readFileSync('/proc/thread-self/io', 'utf8');
  const count = (name: string) => Number(new RegExp(`^${name}: (\\d+)$`, 'mu').exec(io)?.[1]);

  return { calls: count('syscr') + count('syscw'), bytes: count('rchar') + count('wchar') };
}
