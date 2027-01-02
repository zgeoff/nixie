import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import type { NixieClient } from '@heynixie/contract';
import { requestOperatorCode } from '@heynixie/local-server';
import { resolveProgram } from '@zgeoff/rig/e2e';
import { run, start } from '@zgeoff/testing/process';
import type { ProcessHandle } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { buildTestModel } from '../build-test-model.ts';
import { connectStoredModels } from '../connect-stored-models.ts';
import { writeInstalledStore } from '../write-installed-store.ts';
import { buildFaultEnv } from './build-fault-env.ts';
import { formatKillLine } from './format-kill-line.ts';
import { parseTestModel } from './parse-test-model.ts';

export interface FaultNixie {
  // Starts nixie on the folder's store and waits until it serves. With a fault point, it kills
  // itself there; null starts it unarmed.
  readonly start: (faultPoint: string | null) => Promise<ProcessHandle>;

  // Starts nixie with a fault point it meets before it serves, and waits until it has killed itself
  // there.
  readonly startUntilKilled: (faultPoint: string) => Promise<void>;

  // Signs a device in with a code from nixie's host socket, as nixie enrol-code gets one, and
  // returns its token, which a later start on the same store still accepts.
  readonly enrol: (nixie: ProcessHandle) => Promise<string>;
  readonly connect: (nixie: ProcessHandle, token: string) => NixieClient;
}

// Short enough that the failure, which holds nixie's output, comes before the lane's 15 s limit.
const START_KILL_WAIT_MS = 8000;

// Installs a store in folder and returns the test build of nixie on it, with env added to its
// settings. The store has an account at the test model that env names. The caller's test removes the
// folder.
export async function createFaultNixie(
  folder: string,
  env: Readonly<Record<string, string>> = {},
): Promise<FaultNixie> {
  const program = await resolveProgram('nixie');
  const store = await writeInstalledStore(folder);

  const testModel = env['NIXIE_TEST_MODEL'];

  if (testModel !== undefined) {
    await connectStoredModels(store, buildTestModel(parseTestModel(testModel)), Date.now());
  }

  const settings = {
    ...env,
    NIXIE_DATA_PATH: store.dataPath,
    NIXIE_ROOT_KEY_PATH: store.rootKeyPath,

    // a killed nixie removes none of its temp folders, so they go with the test's
    TMPDIR: folder,
  };

  return {
    start: (faultPoint) =>
      start(program.command, {
        args: ['start'],
        cwd: program.cwd,
        env: (port) =>
          buildFaultEnv(process.env, {
            ...settings,
            NIXIE_PORT: String(port),
            NIXIE_FAULT_POINT: faultPoint ?? undefined,
          }),
        ready: { stdout: /"event":"nixie\.serving"/u },
      }),
    startUntilKilled: async (faultPoint) => {
      const ended = await run(program.command, {
        args: ['start'],
        cwd: program.cwd,
        env: buildFaultEnv(process.env, { ...settings, NIXIE_FAULT_POINT: faultPoint }),
        timeoutMs: START_KILL_WAIT_MS,
      });

      invariant(
        ended.stderr.split('\n').includes(formatKillLine({ name: faultPoint })),
        `nixie exited with ${String(ended.exitCode)}, and not by its kill at ${faultPoint}; its output:\n${ended.stdout}${ended.stderr}`,
      );
    },
    enrol: async (nixie) => {
      const requested = await requestOperatorCode(`${store.dataPath}.host.sock`, fetch);

      invariant(requested.kind === 'issued', `nixie gave no code: ${JSON.stringify(requested)}`);

      const enrolled = await buildClient(nixie.url, {}).session.enrol({
        clientActionID: `enrol-laptop-${crypto.randomUUID()}`,
        code: requested.code,
        deviceName: 'Laptop',
        tokenDelivery: 'bearer',
      });

      invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

      return enrolled.token;
    },
    connect: (nixie, token) => buildClient(nixie.url, { authorization: `Bearer ${token}` }),
  };
}

function buildClient(url: string, headers: Readonly<Record<string, string>>): NixieClient {
  return buildNixieClient({
    baseURL: url,
    fetch: (input, init) => fetch(input, init),
    headers: { [clientHeaderName]: 'recover', ...headers },
  });
}
