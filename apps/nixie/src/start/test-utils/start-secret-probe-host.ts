import { onTestFinished } from 'bun:test';
import { defineFeature, done, openInstallation, startHost } from '@heynixie/kernel';
import type { WaysOut } from '@heynixie/network';
import { secrets, withSecrets } from '@heynixie/secrets';
import type { FetchWithSecret } from '@heynixie/secrets';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { InstalledStore } from '../../test-utils/write-installed-store.ts';
import { buildNixie } from '../build-nixie.ts';
import { NIXIE_ROLES } from '../constants.ts';
import { openNixieKeyRing } from '../open-nixie-key-ring.ts';
import { systemIDs } from '../system-ids.ts';

export interface SecretProbePlan {
  readonly store: InstalledStore;

  // The one site the probe's secrets go to, such as https://shed.test:4430. It renews a grant at
  // /token and answers a read at /shed.
  readonly origin: string;

  // The network the host starts with in place of the real one.
  readonly network: WaysOut;
}

const DEPS = { clock: systemClock, ids: systemIDs };

// The standard distribution's host plan on an installed store, with one probe feature added that
// holds sign-in grants and fetches its site with one of them. The host stops when the test ends.
export async function startSecretProbeHost(plan: SecretProbePlan) {
  const key = openNixieKeyRing(plan.store.rootKeyPath);

  invariant(key.kind === 'opened', `the root key did not open: ${JSON.stringify(key)}`);

  const opened = await openSqliteStore(plan.store.dataPath, { onCommitHookError: logError });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  // What the test's end closes, last opened first, so a start that fails partway still closes the
  // store. A second close of the store does nothing.
  const closing: (() => Promise<unknown>)[] = [() => opened.store.close()];

  onTestFinished(async () => {
    for (const close of closing.toReversed()) {
      await close();
    }
  });

  const installation = await openInstallation(opened.store, {
    ...DEPS,
    keyRing: key.keyRing,
    roles: NIXIE_ROLES,
  });

  invariant(installation.kind === 'opened', `the store did not open: ${installation.kind}`);

  const nixie = buildNixie(installation.actors, {
    zone: 'UTC',
    ...DEPS,
    network: plan.network,
    addedRows: { 'probe.read': ['you'] },
  });

  closing.push(() => nixie.closeSearch());

  const web = withSecrets(plan.network, nixie.built.vault.unsealing);
  const probe = buildProbeFeature(plan.origin, web.fetch);

  const started = await startHost(
    installation,
    { ...nixie, features: [...nixie.features, probe.feature] },
    { onWorkerFailure: logError },
  );

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  closing.push(() => started.host.stop());

  const owner = started.host.capability(installation.actors.owner, ['probe.read', 'kernel.result']);

  return {
    // Keeps the value as one of the probe's secrets, and returns its ref.
    put: (value: string) =>
      started.host.writePorts((wired) => probe.tokens.put({ wired }, { value, label: 'the shed' })),

    // Reads the site with the secret, and returns what the action kept of the reply.
    read: async (ref: string) => {
      const read = await owner.act('probe.read', { ref });

      invariant('actionID' in read && read.actionID !== undefined, 'the read has no action');

      return owner.act('kernel.result', { actionID: read.actionID });
    },
  };
}

function logError(error: unknown): void {
  console.error(error);
}

function buildProbeFeature(origin: string, fetch: FetchWithSecret) {
  const kit = defineFeature<object>()({
    name: 'probe',
    subjects: {},
    migrations: [],
    uses: {
      tokens: secrets.use({
        type: 'token',
        sites: {
          origins: [origin],
          methods: ['GET'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },

        // The vault renews the grant through the network the app gave it, before the read uses it.
        signIn: { tokenURL: `${origin}/token`, origins: [origin], clientID: 'nixie-shed' },
      }),
    },
  });

  const tokens = kit.uses.tokens;

  const read = kit.operation({
    description: 'Reads the test site with one of the probe secrets.',
    input: z.object({ ref: z.string() }),
    output: z.object({ text: z.string() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read the shed.', fields: [] }),
    prepare: async (input, context) => {
      const reply = await fetch(`${origin}/shed`, {
        secret: tokens.seal(input.ref),
        signal: context.signal,
      });

      return reply.text();
    },
    apply: (_tx, _input, prepared) => Promise.resolve(done({ text: prepared })),
  });

  return { tokens, feature: kit.feature({ operations: { 'probe.read': read } }) };
}
