export interface TestArgsReads {
  readonly readText: (path: string) => string | null;

  readonly parentPid: number;
}

// A preload's process.argv holds only the first test file, so the arguments come from /proc. A
// `--parallel` worker runs with `--test-worker`, and its parent's command line names the files.
// Returns null on a host with no /proc.
export function readTestArgs(reads: Readonly<TestArgsReads>): readonly string[] | null {
  const own = readCommandLine('/proc/self/cmdline', reads);

  if (own === null) {
    return null;
  }

  const commandLine = own.includes('--test-worker')
    ? readCommandLine(`/proc/${reads.parentPid}/cmdline`, reads)
    : own;

  if (commandLine === null) {
    return null;
  }

  const testIndex = commandLine.indexOf('test');

  return testIndex === -1 ? [] : commandLine.slice(testIndex + 1);
}

function readCommandLine(path: string, reads: Readonly<TestArgsReads>): readonly string[] | null {
  const text = reads.readText(path);

  return text === null ? null : text.split('\0').filter((arg) => arg !== '');
}
