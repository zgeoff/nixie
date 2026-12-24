import { mkdir, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { ignoreRejection, systemClock } from '@zgeoff/std';
import { makeStdoutWriter } from './bridge/make-stdout-writer.ts';
import { runBridge } from './bridge/run-bridge.ts';
import {
  GUEST_FOLDER,
  GUEST_IDLE_MS,
  GUEST_LOCK_PATH,
  GUEST_LOG_PATH,
  GUEST_SOCKET_PATH,
} from './constants.ts';
import { startGuest } from './desk/start-guest.ts';

// connect carries one connection between its own streams and the guest, and starts the guest when
// none runs. serve is the guest itself.
const parsed = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: { 'idle-ms': { type: 'string' } },
});

const [command] = parsed.positionals;
const idleMs = Number(parsed.values['idle-ms'] ?? GUEST_IDLE_MS);

// how long a guest gets to end, and the next one to have its desktop up
const START_WAIT_MS = 60_000;

if (command === 'serve') {
  await startGuest({
    bridgeScript: join(dirname(Bun.main), 'bridge.js'),
    idleMs,
    clock: systemClock,
    log: (line) => {
      process.stderr.write(`${line}\n`);
    },
    exit: (exitCode) => {
      process.exit(exitCode);
    },
  });
} else if (command === 'connect') {
  await mkdir(GUEST_FOLDER, { recursive: true, mode: 0o700 });

  await runBridge({
    input: Bun.stdin.stream(),
    write: makeStdoutWriter(),
    socketPath: GUEST_SOCKET_PATH,
    lockPath: GUEST_LOCK_PATH,
    startGuest: () => {
      ignoreRejection(startServing(), 'the bridge ends when no guest comes up');
    },
    startWaitMs: START_WAIT_MS,
    clock: systemClock,
  });

  process.exit(0);
} else {
  process.stderr.write('say connect or serve\n');
  process.exit(2);
}

// Starts the guest in a session of its own, with none of this process's streams, so that it lives on
// when this process ends.
async function startServing(): Promise<void> {
  const log = await open(GUEST_LOG_PATH, 'w', 0o600);

  try {
    Bun.spawn(
      ['setsid', '--fork', process.execPath, Bun.main, 'serve', `--idle-ms=${String(idleMs)}`],
      { cwd: '/', stdin: 'ignore', stdout: log.fd, stderr: log.fd },
    );
  } finally {
    await log.close();
  }
}
