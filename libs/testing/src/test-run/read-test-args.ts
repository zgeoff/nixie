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

  const ownArgs = sliceTestArgs(own);

  if (ownArgs[0] !== '--test-worker') {
    return ownArgs;
  }

  const parent = readCommandLine(`/proc/${reads.parentPid}/cmdline`, reads);

  return parent === null ? null : sliceTestArgs(parent);
}

function readCommandLine(path: string, reads: Readonly<TestArgsReads>): readonly string[] | null {
  const text = reads.readText(path);

  // Each argument ends in a NUL, and an empty argument stays: bun test reads `""` as a filter that
  // matches every file.
  return text === null ? null : text.split('\0').slice(0, -1);
}

function sliceTestArgs(commandLine: readonly string[]): readonly string[] {
  const testIndex = commandLine.indexOf('test');

  return testIndex === -1 ? [] : commandLine.slice(testIndex + 1);
}
