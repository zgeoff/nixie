import { isAbsolute, relative, resolve } from 'node:path';

export interface WideRunRequest {
  readonly environment: Readonly<Record<string, string | undefined>>;

  // The arguments after `bun test`, or null when the command line can't be read.
  readonly args: readonly string[] | null;

  readonly cwd: string;

  readonly probeFile: (path: string) => boolean;
}

// rig refuses a wide run outside CI, and a bare `bun test` skips rig, so the test preload refuses
// one too, unless rig started it or every path it gets names a test file. Returns the message to
// print, or null when the run may go ahead.
export function readWideRunRefusal(request: Readonly<WideRunRequest>): string | null {
  const environment = request.environment;

  if (
    environment['RIG_TEST_RUN'] !== undefined ||
    isSwitchedOn(environment['CI']) ||
    isSwitchedOn(environment['RIG_ALLOW_WIDE_RUN']) ||
    request.args === null
  ) {
    return null;
  }

  const paths = collectPaths(request.args);

  if (paths.length > 0 && paths.every((path) => probeNamedTestFile(path, request))) {
    return null;
  }

  return formatWideRunMessage(['bun', 'test', ...request.args].join(' '));
}

function isSwitchedOn(value: string | undefined): boolean {
  return value !== undefined && value !== '' && value !== '0' && value !== 'false';
}

// The options of `bun test` that take their value as the next argument, so that value is no path.
const valueOptions = new Set([
  '-t',
  '--test-name-pattern',
  '--timeout',
  '--preload',
  '-r',
  '--rerun-each',
  '--seed',
  '--max-concurrency',
  '--path-ignore-patterns',
  '--coverage-reporter',
  '--coverage-dir',
  '--reporter',
  '--reporter-outfile',
  '-c',
  '--config',
  '--env-file',
  '--tsconfig-override',
]);

function collectPaths(args: readonly string[]): readonly string[] {
  return args.filter(
    (arg, index) => !arg.startsWith('-') && !valueOptions.has(args[index - 1] ?? ''),
  );
}

const testFilePattern = /\.test\.tsx?$/u;

function probeNamedTestFile(path: string, request: Readonly<WideRunRequest>): boolean {
  const absolute = resolve(request.cwd, path);
  const fromCwd = relative(request.cwd, absolute);

  return (
    testFilePattern.test(absolute) &&
    !fromCwd.startsWith('..') &&
    !isAbsolute(fromCwd) &&
    request.probeFile(absolute)
  );
}

function formatWideRunMessage(commandLine: string): string {
  return [
    `You may be running in a small sandbox. A run over a folder, a lane or the whole suite is slow there and can time out tests your change didn't break, and a bare \`bun test\` runs other lanes' files under the unit lane's settings, so nixie's test preload refused \`${commandLine}\`.`,
    "Instead, run `bun run test:related` for the tests your change reaches, or name the test files you're working on.",
    'CI runs the full suite on every push.',
    'If you mean to run it here, set RIG_ALLOW_WIDE_RUN=1.',
    '',
  ].join('\n');
}
