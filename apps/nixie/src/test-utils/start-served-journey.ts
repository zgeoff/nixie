import { readFile } from 'node:fs/promises';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import type { NixieClient } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import type { Clock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { runNixieCommand } from '../run-nixie-command.ts';
import { openImpdRuntime } from '../start/open-impd-runtime.ts';
import { findServingURL } from './find-serving-url.ts';
import { readGuestProgram } from './read-guest-program.ts';
import type { InstalledStore } from './write-installed-store.ts';
import type { JourneyModel } from './write-journey-model.ts';

interface EnrolledDevice {
  readonly sessionID: string;
  readonly token: string;
}

export interface ServedJourneyOptions {
  // The scripted model nixie start runs its guests on, which the store gets an account at; left out,
  // nixie runs no model.
  readonly model?: JourneyModel;

  // The web client's build, which nixie serves beside the API; left out, it serves the API only.
  readonly webDir?: string;

  // The clock nixie reads; left out, the system clock.
  readonly clock?: Clock;
}

export interface ServedJourney {
  readonly url: string;

  // The port it serves on, which a restart passes again so an enrolled device reaches it.
  readonly port: number;

  // A fresh code from nixie enrol-code, as a person runs it on the host.
  readonly issueCode: () => Promise<string>;

  // Signs a new device in with a code from nixie enrol-code, as a person does from the host.
  readonly enrol: (deviceName: string) => Promise<EnrolledDevice>;

  // The served API as a device signed in with token reaches it.
  readonly client: (token: string) => NixieClient;

  // Every line that nixie printed, in order.
  readonly lines: readonly string[];

  // Stops nixie as SIGTERM does and returns the command's exit code.
  readonly stop: () => Promise<number>;
}

// Runs nixie start in this process on the store, serving the API on loopback, as an operator runs
// it. It reads only the store and key the test passes, never the process environment. Port 0 picks
// a free port. The caller stops it before it removes the folder.
export async function startServedJourney(
  store: InstalledStore,
  port: number,
  options: ServedJourneyOptions = {},
): Promise<ServedJourney> {
  const model = options.model;

  await model?.connect(store, options.clock?.now() ?? Date.now());

  const env = {
    NIXIE_DATA_PATH: store.dataPath,
    NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
    ...model?.env,
    ...(options.webDir === undefined ? {} : { NIXIE_WEB_DIR: options.webDir }),
  };

  const lines: string[] = [];
  const stopRequested = Promise.withResolvers<void>();

  const run = (argv: readonly string[], until: Promise<void>, extra: Record<string, string>) =>
    runNixieCommand({
      argv,
      fetch,
      openRuntime: model?.ports.openRuntime ?? openImpdRuntime,
      readGuestScript: model?.ports.readGuestScript ?? readGuestProgram,
      ...(model === undefined ? {} : { model: model.ports.model }),
      readText: (path) => readFile(path, 'utf8'),
      ...(options.clock === undefined ? {} : { clock: options.clock }),
      env: { ...env, ...extra },
      print: (line) => {
        lines.push(line);
      },
      stopRequested: until,
    });

  const exited = run(['start'], stopRequested.promise, { NIXIE_PORT: String(port) });

  const stop = () => {
    stopRequested.resolve();

    return exited;
  };

  const url = await waitFor(async () => {
    const serving = findServingURL(lines);

    if (serving === null) {
      const early = await Promise.race([exited, Promise.resolve(null)]);

      invariant(early === null, `nixie start exited ${String(early)}: ${lines.join('\n')}`);
    }

    invariant(serving !== null, `nixie does not serve yet: ${lines.join('\n')}`);

    return serving;
  }).catch(async (error: unknown) => {
    // The command opens its listener before it announces the address. A late start still
    // needs to finish stopping before the caller removes its store.
    await toSettledResult(stop());

    throw error;
  });

  const client = (token: string | null): NixieClient =>
    buildNixieClient({
      baseURL: url,
      fetch: (input, init) => fetch(input, init),
      headers: {
        [clientHeaderName]: 'journey',
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      },
    });

  const issueCode = async () => {
    const before = lines.length;

    const code = await run(['enrol-code'], Promise.resolve(), {});

    const printed = lines.slice(before).join('\n');
    const issued = /^enrolment code (?<code>\S+),/mu.exec(printed)?.groups?.['code'];

    invariant(code === 0 && issued !== undefined, `nixie enrol-code printed no code: ${printed}`);

    return issued;
  };

  const enrol = async (deviceName: string) => {
    const issued = await issueCode();

    const enrolled = await client(null).session.enrol({
      clientActionID: `enrol-${deviceName}`,
      code: issued,
      deviceName,
      tokenDelivery: 'bearer',
    });

    invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

    return { sessionID: enrolled.sessionID, token: enrolled.token };
  };

  return {
    url,
    port: Number(new URL(url).port),
    issueCode,
    enrol,
    client,
    lines,
    stop,
  };
}
