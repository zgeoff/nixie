import { onTestFinished } from 'bun:test';
import { MEMORY_KILLS_ARGV } from '@heynixie/sandbox';
import type { TestGuest, TestImpd, TestImpdOptions } from '@impz/testing';
import { TEST_TOKEN, startTestImpd } from '@impz/testing';
import { buildImpPort } from '../port/build-imp-port.ts';
import type { ImpExec, ImpExecOptions, ImpImage, ImpPort } from '../types.ts';

// @impz/testing runs no command and pulls no image, so each exec here runs on the host, which is no
// isolation: these tests prove the runtime's contract with impd, its reverse forward included, and
// the Docker runtime's tests prove isolation.

export interface FakeExec {
  readonly name: string;
  readonly argv: readonly string[];
  readonly options: ImpExecOptions;
  readonly signals: string[];
}

export interface FakeImp {
  readonly impd: TestImpd;
  readonly port: ImpPort;

  // the one token that impd takes
  readonly token: string;
  readonly execs: FakeExec[];
  readonly images: Map<string, ImpImage>;
  readonly imageAdds: ImpImage[];

  // the body a GET from the imp's guest to the port gets through its reverse forward, or null when
  // nothing listens there
  readonly readForwardedBody: (impName: string, guestPort: number) => Promise<string | null>;

  // a count the guest's memory.events holds, no such file, or a connection that drops mid-read
  memoryKills: number | 'missing' | 'lost';
  refuseImageAdd: boolean;
}

type FakeState = Omit<FakeImp, 'port' | 'readForwardedBody' | 'token'>;

export async function startFakeImp(options: TestImpdOptions = {}): Promise<FakeImp> {
  const impd = await startTestImpd({
    ...options,
    features: { backupOptOut: true, ...options.features },
  });

  const stack = new AsyncDisposableStack();

  onTestFinished(async () => {
    await stack.disposeAsync();
    await impd.stop();
  });

  const real = buildImpPort({ url: impd.url, token: TEST_TOKEN });

  const guests = new Map<string, TestGuest>();
  const seeded = new Map<string, Promise<void>>();

  const state: FakeState = {
    impd,
    execs: [],
    images: new Map(),
    imageAdds: [],
    memoryKills: 0,
    refuseImageAdd: false,
  };

  const getGuest = (impName: string): TestGuest => {
    const guest = guests.get(impName);

    if (guest === undefined) {
      throw new Error(`no imp named ${impName} was created through this port`);
    }

    return guest;
  };

  const port: ImpPort = {
    ...real,

    // impd boots an imp only from an image it holds, and the runtime opens the forward before its
    // create returns, so each create seeds the image once and starts the imp's guest
    createImp: async (input) => {
      const seeding = seeded.get(input.image) ?? impd.seedImage(input.image);

      seeded.set(input.image, seeding);

      await seeding;

      await real.createImp(input);

      const guest = await impd.startGuest(input.name);

      guests.set(input.name, guest);
    },
    listImages: () => Promise.resolve([...state.images.values()]),
    addImage: (image) => {
      state.imageAdds.push(image);

      if (state.refuseImageAdd) {
        return Promise.reject(new Error('this token may not add images'));
      }

      state.images.set(image.name, image);

      return Promise.resolve();
    },
    openExec: (name, argv, execOptions) => {
      if (isSameArgv(argv, MEMORY_KILLS_ARGV)) {
        return Promise.resolve(startMemoryKillsExec(state.memoryKills));
      }

      const exec: FakeExec = { name, argv, options: execOptions, signals: [] };

      state.execs.push(exec);

      return Promise.resolve(startHostExec(exec, stack));
    },
  };

  return Object.assign(state, {
    port,
    token: TEST_TOKEN,
    readForwardedBody: (impName: string, guestPort: number) =>
      readForwardedBody(getGuest(impName), guestPort),
  });
}

function isSameArgv(argv: readonly string[], expected: readonly string[]): boolean {
  return argv.length === expected.length && argv.every((arg, index) => arg === expected[index]);
}

function startMemoryKillsExec(memoryKills: FakeImp['memoryKills']): ImpExec {
  const events =
    typeof memoryKills === 'number'
      ? `low 0\nhigh 0\nmax ${String(memoryKills)}\noom ${String(memoryKills)}\noom_kill ${String(memoryKills)}\noom_group_kill 0\n`
      : '';

  const exit =
    memoryKills === 'lost'
      ? Promise.reject(new Error('CONNECTION_CLOSED'))
      : Promise.resolve({ code: 0, signal: null });

  void settleQuietly(exit);

  return {
    started: Promise.resolve(),
    stdout: new Blob([events]).stream(),
    stderr: new Blob([]).stream(),
    write: () => Promise.resolve(),
    closeStdin: () => Promise.resolve(),
    sendSignal: () => {},
    close: () => {},
    exit,
  };
}

// A rejection that nothing awaits must not fail the test run.
async function settleQuietly(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch {}
}

function startHostExec(exec: FakeExec, stack: AsyncDisposableStack): ImpExec {
  const child = Bun.spawn([...exec.argv], {
    env: { PATH: process.env['PATH'] ?? '/usr/bin:/bin', ...exec.options.env },
    ...(exec.options.cwd === undefined ? {} : { cwd: exec.options.cwd }),
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
    detached: true,
  });

  stack.defer(() => {
    sendGroupSignal(child.pid, 'SIGKILL');
  });

  return {
    started: Promise.resolve(),
    stdout: child.stdout,
    stderr: child.stderr,
    write: async (data) => {
      await child.stdin.write(data);
      await child.stdin.flush();
    },
    closeStdin: async () => {
      await child.stdin.end();
    },
    sendSignal: (signal) => {
      exec.signals.push(signal);

      sendGroupSignal(child.pid, 'SIGTERM');
    },
    close: () => {
      sendGroupSignal(child.pid, 'SIGKILL');
    },
    exit: readHostExit(child),
  };
}

function sendGroupSignal(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {}
}

async function readHostExit(child: Bun.Subprocess) {
  await child.exited;

  return child.signalCode === null
    ? { code: child.exitCode, signal: null }
    : { code: null, signal: String(child.signalCode) };
}

async function readForwardedBody(guest: TestGuest, guestPort: number): Promise<string | null> {
  const [connected] = await Promise.allSettled([guest.connect(guestPort)]);

  if (connected.status === 'rejected') {
    return null;
  }

  const stream = connected.value;
  const chunks: Uint8Array[] = [];
  const ended = Promise.withResolvers<void>();

  stream.on('data', (chunk: Uint8Array) => {
    chunks.push(chunk);
  });

  stream.once('end', ended.resolve);
  stream.once('close', ended.resolve);
  stream.on('error', ended.resolve);
  stream.write('GET / HTTP/1.1\r\nHost: guest\r\nConnection: close\r\n\r\n');

  await ended.promise;

  stream.destroy();

  const response = new TextDecoder().decode(Buffer.concat(chunks));

  return response.slice(response.indexOf('\r\n\r\n') + 4);
}
