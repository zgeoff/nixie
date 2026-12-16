import type { Logger } from '@heynixie/logger';
import invariant from 'tiny-invariant';
import { startServer } from '../server/start-server';
import type { CLIClock, CLIFlags, CLIIO, ServerClock } from '../types';

// Bun as PID 1 ignores SIGTERM unless the process handles it, so serve waits for the signal
// itself.
export async function runServe(flags: CLIFlags, io: CLIIO): Promise<number> {
  invariant(io.fetch !== undefined, 'the serve command runs with the fetch that main passes');

  const server = await startServer({
    configPath: flags.config,
    manifestPath: flags.manifest,
    sopsArgv: [flags.sops],
    ...(flags.encoder === '' ? {} : { encoderDir: flags.encoder }),
    log: io.log,
    fetch: io.fetch,
    ...(io.createSandboxAdapter === undefined
      ? {}
      : { createSandboxAdapter: io.createSandboxAdapter }),
    ...pickServerClock(io),
    ...(io.credentialSite === undefined ? {} : { credentialSite: io.credentialSite }),
    ...(io.speech === undefined ? {} : { speech: io.speech }),
  });

  const exitCode = await Promise.race([
    waitForStopSignal(io, server.log),
    waitForFailure(server.failed),
    waitForReset(server.reset),
  ]);

  await server.stop();

  return exitCode;
}

function pickServerClock(io: CLIClock): ServerClock {
  if (io.harness !== undefined) {
    return { harness: io.harness };
  }

  invariant(io.clock !== undefined, 'the serve command runs with the clock that main passes');

  return { clock: io.clock };
}

async function waitForStopSignal(io: CLIIO, log: Logger): Promise<number> {
  const signal = await io.waitForSignal();

  log('signal.received', { signal });

  return 0;
}

async function waitForFailure(failed: Promise<unknown>): Promise<number> {
  await failed;

  return 1;
}

async function waitForReset(reset: Promise<void>): Promise<number> {
  await reset;

  return 0;
}
