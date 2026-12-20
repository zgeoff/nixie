import { onTestFinished } from 'bun:test';
import type { Socket } from 'node:net';
import { createServer } from 'node:net';
import { MEMORY_KILLS_ARGV } from '@heynixie/sandbox';
import type { TestGuest, TestImpd, TestImpdOptions } from '@impz/testing';
import { TEST_TOKEN, startTestImpd } from '@impz/testing';
import { buildImpPort } from '../port/build-imp-port.ts';
import type { ImpExec, ImpExecOptions, ImpImage, ImpPort } from '../types.ts';

// @impz/testing runs no command and pulls no image, so each exec here runs on the host, which is no
// isolation: these tests prove the adapter's contract with impd, its reverse forward included, and
// the Docker test sandboxes prove isolation.

export interface FakeExec {
  readonly name: string;
  readonly argv: readonly string[];
  readonly options: ImpExecOptions;
  readonly signals: string[];
}

export interface FakeImp {
  readonly impd: TestImpd;
  readonly port: ImpPort;
  readonly guestToolPort: number;
  readonly execs: FakeExec[];
  readonly images: Map<string, ImpImage>;
  readonly imageAdds: ImpImage[];

  // whether a connection to the tool port in the imp's guest reaches its reverse forward
  readonly probeForward: (impName: string) => Promise<boolean>;

  // the body a GET from the imp's guest to the port gets through its reverse forward, or null when
  // nothing listens there
  readonly readForwardedBody: (impName: string, guestPort: number) => Promise<string | null>;

  // a count the guest's memory.events holds, no such file, or a connection that drops mid-read
  memoryKills: number | 'missing' | 'lost';
  refuseImageAdd: boolean;

  // how many imp removals to refuse before impd sees one, as a network blip would
  removalsToRefuse: number;

  // each name the adapter asked to remove, refused or not
  readonly removals: string[];
}

type FakeState = Omit<FakeImp, 'port' | 'guestToolPort' | 'probeForward' | 'readForwardedBody'> & {
  execImp: string | null;
};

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
    removalsToRefuse: 0,
    removals: [],
    execImp: null,
  };

  const getGuest = (impName: string): TestGuest => {
    const guest = guests.get(impName);

    if (guest === undefined) {
      throw new Error(`no imp named ${impName} was created through this port`);
    }

    return guest;
  };

  const guestToolPort = await startToolBridge(stack, () => state.execImp, getGuest);

  const port: ImpPort = {
    ...real,

    // impd boots an imp only from an image it holds, and the adapter opens the tool route before its
    // create returns, so each create seeds the image once and starts the imp's guest
    createImp: async (input) => {
      const seeding = seeded.get(input.image) ?? impd.seedImage(input.image);

      seeded.set(input.image, seeding);

      await seeding;

      await real.createImp(input);

      const guest = await impd.startGuest(input.name);

      guests.set(input.name, guest);
    },
    removeImp: (name) => {
      state.removals.push(name);

      if (state.removalsToRefuse > 0) {
        state.removalsToRefuse -= 1;

        return Promise.reject(new Error('the connection to impd dropped'));
      }

      return real.removeImp(name);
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
      state.execImp = name;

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
    guestToolPort,
    probeForward: async (impName: string) => {
      try {
        const stream = await getGuest(impName).connect(guestToolPort);

        stream.destroy();

        return true;
      } catch {
        return false;
      }
    },
    readForwardedBody: (impName: string, guestPort: number) =>
      readForwardedBody(getGuest(impName), guestPort),
  });
}

// A process in the imp dials the tool port of the guest, and impd's reverse forward carries it to
// the host. Here each connection goes to the imp that ran the last exec, so tests whose commands
// run at once in two imps would cross.
async function startToolBridge(
  stack: AsyncDisposableStack,
  readExecImp: () => string | null,
  getGuest: (impName: string) => TestGuest,
): Promise<number> {
  const sockets = new Set<Socket>();

  const bound = { port: 0 };

  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});

    socket.once('close', () => {
      sockets.delete(socket);
    });

    void bridgeToGuest(socket, readExecImp(), getGuest, bound.port);
  });

  const listening = Promise.withResolvers<void>();

  server.listen(0, '127.0.0.1', listening.resolve);

  await listening.promise;

  const address = server.address();

  bound.port = typeof address === 'object' && address !== null ? address.port : 0;

  stack.defer(() => {
    for (const socket of sockets) {
      socket.destroy();
    }

    server.close();
  });

  return bound.port;
}

// impd closes a guest connection that no forward pairs within 10 s, and the stand-in guest never
// does, so the bridge ends a dial to a route that is down sooner.
const PAIRING_LIMIT_MS = 500;

async function bridgeToGuest(
  socket: Socket,
  impName: string | null,
  getGuest: (impName: string) => TestGuest,
  port: number,
): Promise<void> {
  try {
    if (impName === null) {
      throw new Error('no exec has run, so no imp holds the tool port');
    }

    const stream = await connectWithin(getGuest(impName), port, PAIRING_LIMIT_MS);

    stream.on('error', () => {
      socket.destroy();
    });

    stream.once('close', () => {
      socket.destroy();
    });

    socket.once('close', () => {
      stream.destroy();
    });

    socket.pipe(stream);
    stream.pipe(socket);
  } catch {
    socket.destroy();
  }
}

async function connectWithin(guest: TestGuest, port: number, limitMs: number) {
  const timeout = Promise.withResolvers<never>();
  const timer = setTimeout(timeout.reject, limitMs, new Error('no forward paired the connection'));

  void settleQuietly(timeout.promise);

  try {
    return await Promise.race([guest.connect(port), timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
}

// A rejection that nothing awaits must not fail the test run.
async function settleQuietly(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } catch {}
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
