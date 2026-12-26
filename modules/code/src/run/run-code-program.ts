import type { Clock } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { CODE_RUN_LIMITS, CODE_USER_ID, SKILLS_DIRECTORY, WORK_DIRECTORY } from '../constants.ts';
import type {
  CodeExecResult,
  CodeFile,
  CodeLanguage,
  CodeSandbox,
  CodeStep,
  MemoryKillRead,
} from '../types.ts';
import type { OutFile } from './collect-out-listing.ts';
import { collectOutListing, isFilesLimitPassed, sumBytes } from './collect-out-listing.ts';

export interface ProgramRun {
  readonly exit: CodeExecResult;

  // nixie stopped the program at its wall time
  readonly didStop: boolean;

  // from the program's start to its end
  readonly durationMs: number;
  readonly before: MemoryKillRead;
  readonly after: MemoryKillRead;

  // every regular file under out/ that a text can name, in path order, how many others there are,
  // and whether the listing hit the exec cap
  readonly listed: readonly OutFile[];
  readonly filesLeftOut: number;
  readonly isListingCut: boolean;

  // the bytes of each listed file in listing order, or none when out/ passed a files limit
  readonly copied: readonly Uint8Array<ArrayBuffer>[];
}

export interface ProgramTarget {
  readonly sandbox: CodeSandbox;
  readonly clock: Clock;
  readonly language: CodeLanguage;
  readonly program: string;

  // each input at its path in the guest, those under /skills too
  readonly files: readonly CodeFile[];

  // aborting it stops the program, and the call's own timeout aborts it too
  readonly stop: AbortController;

  // hears each step as it begins
  readonly onStep: (step: CodeStep) => void;
}

const PROGRAM_DIRECTORY = '/opt/nixie';

const LANGUAGE_COMMANDS = {
  python: { argv: ['python3'], file: 'main.py' },
  javascript: { argv: ['bun'], file: 'main.js' },
  typescript: { argv: ['bun'], file: 'main.ts' },
  bash: { argv: ['bash'], file: 'main.sh' },
} as const satisfies Record<
  CodeLanguage,
  { readonly argv: readonly string[]; readonly file: string }
>;

// Copies the inputs in, runs the program as code in the work folder, lists out/ and copies the
// files out, unless out/ passes a files limit.
export async function runCodeProgram(target: ProgramTarget): Promise<ProgramRun> {
  const command = LANGUAGE_COMMANDS[target.language];
  const programPath = `${PROGRAM_DIRECTORY}/${command.file}`;

  target.onStep('copy-in');

  await target.sandbox.copyIn([
    ...target.files,
    { path: programPath, content: new TextEncoder().encode(target.program) },
  ]);

  target.onStep('set-up');

  await requireSetup(
    target.sandbox,
    target.files.some((file) => file.path.startsWith(`${SKILLS_DIRECTORY}/`)),
  );

  target.onStep('run');

  const before = await target.sandbox.readMemoryKills();

  const startedAtMs = target.clock.now();

  const ran = await runProgramWithinWallTime(target, [...command.argv, programPath]);

  const durationMs = target.clock.now() - startedAtMs;

  const after = await target.sandbox.readMemoryKills();

  target.onStep('copy-out');

  const listing = await target.sandbox.exec({
    argv: ['find', `${WORK_DIRECTORY}/out`, '-type', 'f', '-printf', String.raw`%s %P\0`],
  });

  const isListingCut = listing.stdout.isCut;
  const found = collectOutListing(listing.stdout.bytes);

  const out = isFilesLimitPassed(found.files, isListingCut)
    ? { listed: found.files, copied: [] }
    : await copyOutFiles(target.sandbox, found.files);

  return {
    exit: ran.exit,
    didStop: ran.didStop,
    durationMs,
    before,
    after,
    listed: out.listed,
    filesLeftOut: found.leftOut,
    isListingCut,
    copied: out.copied,
  };
}

const WORK_SETUP = `mkdir -p ${WORK_DIRECTORY}/out && chown -R ${CODE_USER_ID}:${CODE_USER_ID} ${WORK_DIRECTORY}`;
const SKILLS_SETUP = `chmod -R u=rwX,go=rX ${SKILLS_DIRECTORY}`;

// The work folder belongs to the code user. The skills stay root's, for the program to read and never
// change, whatever mode the copy gave them.
async function requireSetup(sandbox: CodeSandbox, hasSkills: boolean): Promise<void> {
  const setup = await sandbox.exec({
    argv: ['sh', '-c', hasSkills ? `${WORK_SETUP} && ${SKILLS_SETUP}` : WORK_SETUP],
  });

  if (setup.code !== 0) {
    const code = setup.code === null ? (setup.signal ?? 'NO_EXIT') : `EXIT_${setup.code}`;

    throw Object.assign(new Error('the sandbox setup failed'), { code });
  }
}

// The program runs as the code image's unprivileged user, by number, and never as root.
const CODE_RUN_WRAPPER = [
  'setpriv',
  `--reuid=${CODE_USER_ID}`,
  `--regid=${CODE_USER_ID}`,
  '--clear-groups',
  '--',
] as const;

const PROGRAM_ENV = {
  PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
  HOME: '/home/code',
  LANG: 'C.UTF-8',
  MPLBACKEND: 'Agg',
  MPLCONFIGDIR: '/tmp/matplotlib',
  PYTHONDONTWRITEBYTECODE: '1',
};

interface WallTimeState {
  didStop: boolean;
}

async function runProgramWithinWallTime(
  target: ProgramTarget,
  argv: readonly string[],
): Promise<{ readonly exit: CodeExecResult; readonly didStop: boolean }> {
  const timer = new AbortController();

  const state: WallTimeState = { didStop: false };

  void stopAtWallTime(target, timer.signal, state);

  try {
    const exit = await target.sandbox.exec(
      { argv: [...CODE_RUN_WRAPPER, ...argv], cwd: WORK_DIRECTORY, env: PROGRAM_ENV },
      target.stop.signal,
    );

    return { exit, didStop: state.didStop };
  } finally {
    timer.abort();
  }
}

async function stopAtWallTime(
  target: ProgramTarget,
  timer: AbortSignal,
  state: WallTimeState,
): Promise<void> {
  await target.clock.sleep(CODE_RUN_LIMITS.wallTimeMs, timer);

  if (!timer.aborted) {
    state.didStop = true;

    target.stop.abort();
  }
}

interface CopiedOut {
  // the listing with the bytes each file held when it was copied
  readonly listed: readonly OutFile[];
  readonly copied: readonly Uint8Array<ArrayBuffer>[];
}

// A program's detached process can grow a file after the listing, so the copy counts the bytes it
// gets. It copies one file at a time, and gives up at the first byte past the limit, which keeps
// the host's memory within it.
async function copyOutFiles(sandbox: CodeSandbox, listed: readonly OutFile[]): Promise<CopiedOut> {
  const counted: OutFile[] = [];
  const copied: Uint8Array<ArrayBuffer>[] = [];

  for (const file of listed) {
    const [out] = await sandbox.copyOut([`${WORK_DIRECTORY}/${file.path}`]);

    invariant(out, `the sandbox copied out no file for ${file.path}`);

    counted.push({ path: file.path, bytes: out.content.byteLength });
    copied.push(out.content);

    if (sumBytes(counted) > CODE_RUN_LIMITS.outputBytes) {
      return { listed: [...counted, ...listed.slice(counted.length)], copied: [] };
    }
  }

  return { listed: counted, copied };
}
