import { resolve } from 'node:path';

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
    isSwitchedOn(environment['RIG_TEST_RUN']) ||
    isSwitchedOn(environment['CI']) ||
    isSwitchedOn(environment['RIG_ALLOW_WIDE_RUN'])
  ) {
    return null;
  }

  if (request.args === null) {
    return formatUnreadMessage();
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

// Without /proc, as on macOS, the preload can't tell a named file from a folder, so it refuses
// every bare run and points at rig, which checks its own arguments.
function formatUnreadMessage(): string {
  return [
    "nixie's test preload could not read the command line, because this host has no /proc, so it refused a bare `bun test`.",
    'Instead, run `bun run test <file>`, which goes through rig.',
    '',
  ].join('\n');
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
  '--retry',
  '--shard',
  '--timings',
  '--parallel-delay',
]);

// An option from the list takes the next argument as its value, whatever that argument holds.
function collectPaths(args: readonly string[]): readonly string[] {
  const paths: string[] = [];
  let index = 0;

  while (index < args.length) {
    const arg = args[index] ?? '';

    if (valueOptions.has(arg)) {
      index += 2;
    } else {
      if (!arg.startsWith('-')) {
        paths.push(arg);
      }

      index += 1;
    }
  }

  return paths;
}

const testFilePattern = /\.test\.tsx?$/u;

function probeNamedTestFile(path: string, request: Readonly<WideRunRequest>): boolean {
  const absolute = resolve(request.cwd, path);

  return path !== '' && testFilePattern.test(absolute) && request.probeFile(absolute);
}

function formatWideRunMessage(commandLine: string): string {
  return [
    `You may be running in a small sandbox. A run over a folder, a lane or the whole suite is slow there and can time out tests your change didn't break, and a bare \`bun test\` runs other lanes' files under the unit lane's settings, so nixie's test preload refused \`${commandLine}\`.`,
    "Instead, run `bun run test:related` for the tests your change reaches, or name the test files you're working on.",
    'CI runs unit tests on pull requests, e2e, Docker and browser tests on pushes to main, and Imp tests daily or on request.',
    '',
  ].join('\n');
}
