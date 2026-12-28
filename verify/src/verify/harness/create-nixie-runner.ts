import { existsSync, mkdtempSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { ignoreRejection, readOptionalText, toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { parseEnrolmentCode } from '../parse-enrolment-code.ts';
import { advanceNixieClock } from './advance-nixie-clock.ts';
import { readLines } from './read-lines.ts';
import type { ModelKind } from './types.ts';
import { waitForServing } from './wait-for-serving.ts';

const nixieEnvSchema = z
  .object({
    NIXIE_DATA_PATH: z.string(),
    NIXIE_FILES_DIR: z.string().optional(),
    NIXIE_ROOT_KEY_PATH: z.string(),
    NIXIE_MODEL_KEY_PATH: z.string(),
    NIXIE_IMPD_TOKEN_PATH: z.string(),
  })
  .catchall(z.string());

export interface NixieRunnerOptions {
  readonly cliPath: string;

  // nixie's settings, and the only environment it has. The folder of its store holds its key files
  // too, and nothing that a reset may not remove.
  readonly env: Readonly<Record<string, string | undefined>>;

  // The address that stands in for each origin of the internet, by its origin.
  readonly standIns: Readonly<Record<string, string>>;

  // 0 takes a free port at the first start, and keeps it
  readonly port: number;

  // the model of a store that this makes, until a reset names another
  readonly model: ModelKind;

  readonly onLine: (line: string) => void;
}

interface RestoreOptions {
  // moves the store and its files out of the way first, to simulate a restore onto a fresh
  // installation
  readonly setsStoreAside: boolean;
}

export interface NixieRunner {
  readonly dataPath: string;
  readonly readModel: () => ModelKind;

  // Empties the store's folder and installs a new store, on the real time again. nixie must be down.
  readonly reset: (model: ModelKind) => Promise<void>;

  // Puts the backup in the folder in place of the store. nixie must be down. A refused restore throws,
  // and leaves the store as it was.
  readonly restore: (folder: string, options: RestoreOptions) => Promise<void>;

  // Starts nixie on its store and returns the address it names once it serves.
  readonly start: () => Promise<string>;

  // the address on this machine, once nixie has started
  readonly readLocalURL: () => string;

  readonly waitForExit: () => Promise<unknown>;
  readonly issueCode: () => Promise<string>;

  // how far nixie's clock runs ahead of the real one
  readonly readSkippedMs: () => number;
  readonly advanceClock: (skipMs: number) => void;

  // Moves the clock that the next start gets. nixie must be down.
  readonly advanceClockWhileOff: (skipMs: number) => void;

  // Makes nixie's check of the sandbox host fail, or pass again. It holds until a reset.
  readonly updateSandboxHost: (state: 'on' | 'off') => Promise<void>;

  // Makes nixie read its disk as nearly full, or as it is again. It holds until a reset.
  readonly updateDisk: (state: 'full' | 'real') => Promise<void>;

  readonly stop: () => Promise<void>;
}

const keptSchema = z.object({
  model: z.enum(['real', 'scripted']),
  skippedMs: z.number().nonnegative(),
});

interface RunningNixie extends z.infer<typeof keptSchema> {
  child: Bun.Subprocess | null;
  port: number;
}

interface SetAside {
  readonly path: string;

  // the new folder that holds what stood at the path, or null when nothing did
  readonly asideFolder: string | null;
}

// Runs the test build of nixie as a child process on the store in its folder, and installs one when
// the folder holds none.
export async function createNixieRunner(options: NixieRunnerOptions): Promise<NixieRunner> {
  const env = nixieEnvSchema.parse(options.env);
  const folder = dirname(env.NIXIE_DATA_PATH);
  const sandboxHostOffPath = join(folder, 'sandbox-host-off');
  const diskFullPath = join(folder, 'disk-full');

  // A store outlives this program, and nixie's clock must never run back on it. The file is written
  // last, so a folder without it holds no whole store.
  const keptPath = join(folder, 'kept.json');

  const running: RunningNixie = {
    child: null,
    port: options.port,
    model: options.model,
    skippedMs: 0,
  };

  const spawn = (...args: readonly string[]) => {
    // only the start serves
    const port = args[0] === 'start' ? running.port : 0;

    const child = Bun.spawn([process.execPath, options.cliPath, ...args], {
      cwd: folder,
      env: {
        ...env,
        NIXIE_PORT: String(port),
        NIXIE_TEST_SKIPPED_MS: String(running.skippedMs),
        NIXIE_TEST_SANDBOX_HOST_OFF_PATH: sandboxHostOffPath,
        NIXIE_TEST_DISK_FULL_PATH: diskFullPath,
        NIXIE_TEST_STAND_INS: JSON.stringify(options.standIns),
      },

      // the channel that moves nixie's clock
      ipc: () => {},
      stdout: 'pipe',
      stderr: 'pipe',
    });

    ignoreRejection(
      writeErrorLines(child.stderr, options.onLine),
      'the exit of nixie, which its caller waits for, ends its output',
    );

    return child;
  };

  const runCommand = async (...args: readonly string[]): Promise<string> => {
    const child = spawn(...args);

    const [printed, exitCode] = await Promise.all([child.stdout.text(), child.exited]);

    invariant(exitCode === 0, `nixie ${args.join(' ')} exited ${String(exitCode)}: ${printed}`);

    return printed;
  };

  // It replaces the file whole, so a kill in the middle leaves the last one.
  const writeKept = (skippedMs: number): void => {
    writeFileSync(`${keptPath}.next`, JSON.stringify({ model: running.model, skippedMs }));
    renameSync(`${keptPath}.next`, keptPath);
  };

  const reset = async (model: ModelKind) => {
    await mkdir(folder, { recursive: true });
    await rm(keptPath, { force: true });

    for (const name of await readdir(folder)) {
      await rm(join(folder, name), { recursive: true, force: true });
    }

    running.model = model;
    running.skippedMs = 0;

    await writeFile(env.NIXIE_MODEL_KEY_PATH, 'placeholder', { mode: 0o600 });
    await writeFile(env.NIXIE_IMPD_TOKEN_PATH, 'placeholder', { mode: 0o600 });

    await writeFile(env.NIXIE_ROOT_KEY_PATH, crypto.getRandomValues(new Uint8Array(32)), {
      mode: 0o600,
    });

    await runCommand('install');

    writeKept(0);
  };

  const kept = await readOptionalText(keptPath);

  if (kept === undefined) {
    await reset(options.model);
  } else {
    Object.assign(running, keptSchema.parse(JSON.parse(kept)));
  }

  return {
    dataPath: env.NIXIE_DATA_PATH,
    readModel: () => running.model,
    reset,
    restore: async (from, restoring) => {
      const moves: SetAside[] = [];

      const runRestore = async () => {
        if (restoring.setsStoreAside) {
          moves.push(moveAside(env.NIXIE_DATA_PATH));

          const filesDir = env.NIXIE_FILES_DIR;

          // A restore keeps each file that is already there, so the old files would hide one that the
          // backup lacks.
          if (filesDir !== undefined) {
            const move = existsSync(filesDir)
              ? moveAside(filesDir)
              : { path: filesDir, asideFolder: null };

            moves.push(move);
          }
        }

        await runCommand('restore', '--from', from, '--yes');
      };

      const restored = await toSettledResult(runRestore());

      if (restored.status === 'fulfilled') {
        for (const move of moves) {
          if (move.asideFolder !== null) {
            await rm(move.asideFolder, { recursive: true, force: true });
          }
        }

        return;
      }

      const undone = await Promise.allSettled(moves.map((move) => writeBack(move)));

      const failures: unknown[] = [];

      for (const result of undone) {
        if (result.status === 'rejected') {
          failures.push(result.reason);
        }
      }

      if (failures.length > 0) {
        const errors = [restored.reason, ...failures];

        throw new AggregateError(errors, errors.map(String).join('; '), {
          cause: restored.reason,
        });
      }

      throw restored.reason;
    },
    start: async () => {
      const child = spawn('start');

      running.child = child;

      const url = await waitForServing(child.stdout, options.onLine);

      if (running.port === 0) {
        running.port = Number(new URL(url).port);
      }

      return url;
    },
    readLocalURL: () => `http://127.0.0.1:${String(running.port)}`,
    waitForExit: () => running.child?.exited ?? Promise.resolve(),
    issueCode: async () => {
      const printed = await runCommand('enrol-code');

      const code = parseEnrolmentCode(printed);

      invariant(code !== null, 'nixie enrol-code printed no code');

      return code;
    },
    readSkippedMs: () => running.skippedMs,
    advanceClock: (skipMs) => {
      const child = running.child;

      // a killed child has a signal and no exit code
      invariant(
        child?.exitCode === null && child.signalCode === null,
        'nixie is starting, so its clock stays',
      );

      // The file comes first, because nixie writes at the later time as soon as it hears of it.
      writeKept(running.skippedMs + skipMs);

      try {
        advanceNixieClock(running, skipMs);
      } catch (error) {
        writeKept(running.skippedMs);
        throw error;
      }
    },
    advanceClockWhileOff: (skipMs) => {
      writeKept(running.skippedMs + skipMs);

      running.skippedMs += skipMs;
    },
    updateSandboxHost: (state) =>
      state === 'off' ? writeFile(sandboxHostOffPath, '') : rm(sandboxHostOffPath, { force: true }),
    updateDisk: (state) =>
      state === 'full' ? writeFile(diskFullPath, '') : rm(diskFullPath, { force: true }),
    stop: async () => {
      running.child?.kill('SIGTERM');

      await running.child?.exited;
    },
  };
}

async function writeErrorLines(
  stderr: ReadableStream<Uint8Array<ArrayBuffer>>,
  onLine: (line: string) => void,
): Promise<void> {
  for await (const line of readLines(stderr)) {
    onLine(line);
  }
}

function moveAside(path: string): SetAside {
  const asideFolder = mkdtempSync(`${path}.aside-`);

  try {
    renameSync(path, join(asideFolder, basename(path)));
  } catch (error) {
    rmdirSync(asideFolder);
    throw error;
  }

  return { path, asideFolder };
}

async function writeBack(move: SetAside): Promise<void> {
  // what the failed restore wrote there
  await rm(move.path, { recursive: true, force: true });

  if (move.asideFolder !== null) {
    renameSync(join(move.asideFolder, basename(move.path)), move.path);
    rmdirSync(move.asideFolder);
  }
}
