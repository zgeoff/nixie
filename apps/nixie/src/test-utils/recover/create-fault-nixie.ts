import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import type { NixieClient } from '@heynixie/contract';
import { resolveProgram } from '@zgeoff/rig/e2e';
import { start } from '@zgeoff/testing/process';
import type { ProcessHandle } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { requestOperatorCode } from '../../host/request-operator-code.ts';
import { writeInstalledStore } from '../write-installed-store.ts';
import { buildFaultEnv } from './build-fault-env.ts';

export interface FaultNixie {
  // Starts nixie on the folder's store and waits until it serves. With a fault point, it kills
  // itself there; null starts it unarmed.
  readonly start: (faultPoint: string | null) => Promise<ProcessHandle>;

  // Signs a device in with a code from nixie's host socket, as nixie enrol-code gets one, and
  // returns its token, which a later start on the same store still accepts.
  readonly enrol: (nixie: ProcessHandle) => Promise<string>;
  readonly connect: (nixie: ProcessHandle, token: string) => NixieClient;
}

// Installs a store in folder and returns the test build of nixie on it, with env added to its
// settings. The caller's test removes the folder.
export async function createFaultNixie(
  folder: string,
  env: Readonly<Record<string, string>> = {},
): Promise<FaultNixie> {
  const program = await resolveProgram('nixie');
  const store = await writeInstalledStore(folder);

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
    enrol: async (nixie) => {
      const requested = await requestOperatorCode(`${store.dataPath}.host.sock`, fetch);

      invariant(requested.kind === 'issued', `nixie gave no code: ${JSON.stringify(requested)}`);

      const enrolled = await buildClient(nixie.url, {}).session.enrol({
        clientActionID: 'enrol-laptop',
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
