import { readSettings } from '@heynixie/environment';
import { isOneOf, toSettledResult } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { STOP_GRACE_MS } from './constants.ts';
import { installSmall } from './install-small.ts';
import { startSmall } from './start-small.ts';
import type { SmallParts } from './start-small.ts';
import type { Refusal } from './types.ts';

export interface SmallCommandIO extends Pick<SmallParts, 'clock' | 'ids'> {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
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
    onCommitHookError: (error) => {
      io.print(`warning: a commit hook failed: ${String(error)}`);
    },
  };

  const code = await match(command)
    .with('install', () => runInstall(parts, io.print))
    .with('start', () => runStart(parts, io))
    .with('enrol-code', () => runEnrolCode(parts, io.print))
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

function printRefusal(refusal: Refusal, print: SmallCommandIO['print']): number {
  print(`refused ${refusal.reason}: ${refusal.detail}`);

  return 1;
}

async function runStart(
  parts: SmallParts,
  io: Pick<SmallCommandIO, 'print' | 'stopRequested'>,
): Promise<number> {
  const started = await startSmall(parts);

  if (started.kind === 'refused') {
    return printRefusal(started, io.print);
  }

  io.print(`running ${parts.files.dataPath}`);

  await io.stopRequested;

  const report = await started.host.stop({ graceMs: STOP_GRACE_MS });

  return printStop(report, io.print);
}

interface StopReport {
  readonly errors: readonly string[];
  readonly abandoned: readonly string[];
}

function printStop(report: StopReport, print: SmallCommandIO['print']): number {
  for (const line of [...report.errors, ...report.abandoned]) {
    print(`stop left undone: ${line}`);
  }

  return report.errors.length + report.abandoned.length === 0 ? 0 : 1;
}

// Issues a sign-in code as the host. It opens the store itself, so it refuses while a start holds it.
async function runEnrolCode(parts: SmallParts, print: SmallCommandIO['print']): Promise<number> {
  const started = await startSmall(parts);

  if (started.kind === 'refused') {
    return printRefusal(started, print);
  }

  const host = started.host.capability(started.actors.host, started.capabilities.for('host'));

  const settled = await toSettledResult(host.act('devices.issue-operator-code', {}));
  const report = await started.host.stop({ graceMs: 0 });

  if (settled.status === 'rejected') {
    throw settled.reason;
  }

  const issued = settled.value;

  if (issued.kind !== 'done') {
    print(`refused failed: the code ended ${issued.kind}`);
    printStop(report, print);

    return 1;
  }

  const until = new Date(issued.value.expiresAtMs).toISOString();

  print(`enrolment code ${issued.value.code}, works once until ${until}`);

  return printStop(report, print);
}
