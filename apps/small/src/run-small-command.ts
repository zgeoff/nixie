import { readSettings } from '@heynixie/environment';
import { readSocketPath, requestOperatorCode, serveStarting } from '@heynixie/local-server';
import type { Listening } from '@heynixie/local-server';
import { createLog } from '@heynixie/logger';
import { openNetwork, resolveHostAddresses } from '@heynixie/network';
import { checkDataFile } from '@heynixie/store-sqlite';
import { isOneOf, toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { STOP_GRACE_MS } from './constants.ts';
import { installSmall } from './install-small.ts';
import { serveSmall } from './serve-small.ts';
import { startSmall } from './start-small.ts';
import type { SmallParts } from './start-small.ts';
import type { Refusal, StartedSmall } from './types.ts';

export interface SmallCommandIO extends Pick<SmallParts, 'clock' | 'ids'> {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly fetch: typeof fetch;
  readonly print: (line: string) => void;

  // Resolves when the operator asks the running host to stop, such as on SIGTERM.
  readonly stopRequested: Promise<void>;
}

const COMMANDS = ['install', 'start', 'enrol-code'] as const;

const USAGE =
  'usage: install | start | enrol-code, with SMALL_DATA_PATH and SMALL_ROOT_KEY_PATH set';

const smallSettings = z.object({
  SMALL_DATA_PATH: z.string().optional(),
  SMALL_ROOT_KEY_PATH: z.string().optional(),

  // Where your browser reaches it, on this machine alone. Left out, it serves none.
  SMALL_PORT: z
    .string()
    .regex(/^(?:0|[1-9]\d{0,4})$/u, 'must be a port number')
    .transform(Number)
    .refine((port) => port <= 65_535, 'must be a port number')
    .optional(),

  // The folder that a backup job reads. Left out, it makes no backups.
  SMALL_BACKUP_DIR: z.string().optional(),
});

// Returns the process exit code: 0 done, 1 refused or stopped with work undone, 2 a usage mistake.
export async function runSmallCommand(io: SmallCommandIO): Promise<number> {
  const [command, ...rest] = io.argv;

  if (command === undefined || !isOneOf(command, COMMANDS) || rest.length > 0) {
    io.print(USAGE);

    return 2;
  }

  const read = readSettings({
    env: io.env,
    prefix: 'SMALL_',
    schema: smallSettings,
    elsewhere: {},
  });

  if (read.kind === 'refused') {
    for (const line of read.lines) {
      io.print(line);
    }

    // You may need a code to get back in, so a refused setting doesn't stop this one.
    if (command !== 'enrol-code') {
      return 1;
    }
  }

  const dataPath = read.settings.SMALL_DATA_PATH;
  const rootKeyPath = read.settings.SMALL_ROOT_KEY_PATH;

  if (dataPath === undefined || rootKeyPath === undefined) {
    io.print(USAGE);

    return 2;
  }

  const parts: SmallParts = {
    files: { dataPath, rootKeyPath },
    clock: io.clock,
    ids: io.ids,
    backupDir: read.settings.SMALL_BACKUP_DIR ?? null,
    homeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
    origin: null,

    // The program opens no sandbox, so each turn waits. Whoever starts one with a model passes it here.
    model: null,
    network: openNetwork({
      hostAddresses: [],
      deniedRanges: [],
      localOrigins: [],
      resolveHost: resolveHostAddresses,
    }),
    log: createLog({
      // print ends each line itself.
      write: (text) => {
        io.print(text.trimEnd());
      },
      clock: io.clock,
      level: 'info',
    }),
  };

  if (command === 'start') {
    for (const unknown of read.unknownKeys) {
      parts.log('config.unknown_key', { ...unknown }, 'warn');
    }
  }

  const code = await match(command)
    .with('install', () => runInstall(parts, io.print))
    .with('start', () => runStart(parts, io, read.settings.SMALL_PORT ?? null))
    .with('enrol-code', () => runEnrolCode(parts, io))
    .exhaustive();

  return code;
}

async function runInstall(parts: SmallParts, print: SmallCommandIO['print']): Promise<number> {
  const installed = await installSmall(parts);

  if (installed.kind === 'refused') {
    return printRefusal(installed, print);
  }

  print(`installed ${parts.files.dataPath}`);

  return 0;
}

function printRefusal(refusal: Omit<Refusal, 'kind'>, print: SmallCommandIO['print']): number {
  print(`refused ${refusal.reason}: ${refusal.detail}`);

  return 1;
}

async function runStart(
  parts: SmallParts,
  io: Pick<SmallCommandIO, 'print' | 'stopRequested'>,
  port: number | null,
): Promise<number> {
  const issue = checkDataFile(parts.files.dataPath);

  if (issue !== null) {
    return printRefusal(issue, io.print);
  }

  const served = await serveStarting({
    listen: port === null ? null : { hostname: '127.0.0.1', port },
    webDir: null,
    socketPath: readSocketPath(parts.files.dataPath),
    clock: parts.clock,
    log: parts.log,
  });

  if (served.kind === 'refused') {
    return printRefusal(served, io.print);
  }

  const listened = served.listening.port;
  const origin = listened === null ? null : `http://localhost:${String(listened)}`;

  try {
    return await runServed({ ...parts, origin }, io, served.listening);
  } finally {
    await served.listening.stop();
  }
}

async function runServed(
  parts: SmallParts,
  io: Pick<SmallCommandIO, 'print' | 'stopRequested'>,
  listening: Listening,
): Promise<number> {
  const started = await startSmall(parts);

  if (started.kind === 'refused') {
    return printRefusal(started, io.print);
  }

  const report = await stopAfter(started, async () => {
    listening.attach({
      web: parts.origin === null ? null : serveSmall(started, parts),
      health: started.health.status,
      commands: {
        readHealth: started.health.readReport,
        issueCode: async () => {
          const issued = await runCodeOperation(started);

          if (issued.kind !== 'done') {
            throw new Error(`the code ended ${issued.kind}`);
          }

          return issued.value;
        },
      },
    });

    try {
      io.print(`running ${parts.files.dataPath}`);

      if (parts.origin !== null) {
        io.print(`serving ${parts.origin}`);
      }

      await Promise.race([io.stopRequested, started.storeEnded]);
    } finally {
      listening.endRequests();
    }
  });

  return printStop(report, io.print);
}

interface StopReport {
  readonly errors: readonly string[];
  readonly abandoned: readonly string[];
}

// Stops the host once the work ends. Work that throws gets no grace.
async function stopAfter(started: StartedSmall, work: () => Promise<void>): Promise<StopReport> {
  try {
    await work();
  } catch (error) {
    await toSettledResult(started.host.stop({ graceMs: 0 }));

    throw error;
  }

  return started.host.stop({ graceMs: STOP_GRACE_MS });
}

function runCodeOperation(started: StartedSmall) {
  const host = started.host.capability(started.actors.host, started.capabilities.for('host'));

  return host.act('devices.issue-operator-code', {});
}

function printStop(report: StopReport, print: SmallCommandIO['print']): number {
  for (const line of [...report.errors, ...report.abandoned]) {
    print(`stop left undone: ${line}`);
  }

  return report.errors.length + report.abandoned.length === 0 ? 0 : 1;
}

// Asks a nixie that runs for a sign-in code. When none answers, it opens the store and issues the
// code itself.
async function runEnrolCode(
  parts: SmallParts,
  io: Pick<SmallCommandIO, 'fetch' | 'print'>,
): Promise<number> {
  const requested = await requestOperatorCode(readSocketPath(parts.files.dataPath), io.fetch);

  if (requested.kind === 'issued') {
    printCode(requested, io.print);

    return 0;
  }

  if (requested.kind === 'failed') {
    return printRefusal({ reason: 'failed', detail: requested.detail }, io.print);
  }

  const started = await startSmall(parts);

  if (started.kind === 'refused') {
    return printRefusal(started, io.print);
  }

  const settled = await toSettledResult(runCodeOperation(started));
  const report = await started.host.stop({ graceMs: 0 });

  if (settled.status === 'rejected') {
    throw settled.reason;
  }

  const issued = settled.value;

  if (issued.kind !== 'done') {
    printRefusal({ reason: 'failed', detail: `the code ended ${issued.kind}` }, io.print);
    printStop(report, io.print);

    return 1;
  }

  printCode(issued.value, io.print);

  return printStop(report, io.print);
}

interface SignInCode {
  readonly code: string;
  readonly expiresAtMs: number;
}

function printCode(issued: SignInCode, print: SmallCommandIO['print']): void {
  const until = new Date(issued.expiresAtMs).toISOString();

  print(`enrolment code ${issued.code}, works once until ${until}`);
}
