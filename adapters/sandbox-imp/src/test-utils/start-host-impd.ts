import { onTestFinished } from 'bun:test';
import { constants } from 'node:os';
import type { TestExec, TestExit, TestImpd, TestImpdOptions } from '@impz/testing';
import { TEST_TOKEN, startTestImpd } from '@impz/testing';
import { buildImpPort } from '../port/build-imp-port.ts';
import type { ImpPort } from '../types.ts';
import { runHostExec } from './run-host-exec.ts';

export interface HostExec {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;

  // the names of the signals that reached the command
  readonly signals: string[];
}

export interface HostImpd {
  readonly impd: TestImpd;
  readonly port: ImpPort;

  // the one token that impd takes
  readonly token: string;

  // the commands that ran on the host, which none does under an exec handler of the test's own
  readonly execs: HostExec[];
}

// A test impd whose guests run each command on the host, with the port to it. It stops when the
// test ends.
export async function startHostImpd(options: TestImpdOptions = {}): Promise<HostImpd> {
  const execs: HostExec[] = [];

  const runRecordedExec = (run: TestExec): Promise<TestExit> => {
    const exec: HostExec = { argv: run.argv, env: run.env, signals: [] };

    execs.push(exec);

    run.onSignal((signal) => {
      exec.signals.push(toSignalName(signal));
    });

    return runHostExec(run);
  };

  const impd = await startTestImpd({
    ...options,
    guest: { exec: options.guest?.exec ?? runRecordedExec },
  });

  onTestFinished(impd.stop);

  const port = buildImpPort({ url: impd.url, token: TEST_TOKEN });

  return { impd, port, token: TEST_TOKEN, execs };
}

function toSignalName(signal: number): string {
  const entry = Object.entries(constants.signals).find(([, number]) => number === signal);

  return entry?.[0] ?? String(signal);
}
