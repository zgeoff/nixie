import { onTestFinished } from 'bun:test';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { defineFeature, done } from '@heynixie/kernel';
import type { Network } from '@heynixie/network';
import { secrets } from '@heynixie/secrets';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { InstalledStore } from '../../test-utils/write-installed-store.ts';
import type { NetworkSettings } from '../pick-network-settings.ts';
import { systemIDs } from '../system-ids.ts';
import { startTestNixie } from './start-test-nixie.ts';

export interface SecretProbePlan {
  readonly store: InstalledStore;

  // The one site the probe's secrets go to, such as https://shed.test:4430. It renews a grant at
  // /token and answers a read at /shed.
  readonly origin: string;

  // The network the host starts with in place of the real one. Left out, the host opens the real
  // network with these settings, as nixie start does.
  readonly network?: Network;
  readonly networkSettings?: NetworkSettings;

  // Each secret the start reads from a mounted file. The start adds the root key.
  readonly mountedSecrets?: Set<string>;
}

type ProbeFeature = ReturnType<typeof buildProbeFeature>;

// The standard distribution's host as nixie start starts it, with the test network passed only as
// its start option, and a probe feature added that fetches its site with a sign-in grant. A scripted
// model has the conversation call the probe. The host stops when the test ends.
export async function startSecretProbeHost(plan: SecretProbePlan) {
  const scripted = buildScriptedProvider([]);
  let probe: ProbeFeature | null = null;

  const started = await startTestNixie({
    config: { dataPath: plan.store.dataPath, rootKeyPath: plan.store.rootKeyPath, zone: 'UTC' },
    ...(plan.network === undefined ? {} : { network: plan.network }),
    add: () => {
      probe = buildProbeFeature(plan.origin);

      return { features: [probe.feature], rows: { 'probe.read': ['conversation'] } };
    },
    deps: {
      clock: systemClock,
      ids: systemIDs,
      log: throwHookFailure,
      ...(plan.networkSettings === undefined ? {} : { networkSettings: plan.networkSettings }),
      ...(plan.mountedSecrets === undefined ? {} : { mountedSecrets: plan.mountedSecrets }),
      model: {
        bootstrap: {
          profile: {
            api: 'anthropic-messages',
            model: 'orchard-large',
            baseURL: 'https://models.orchard.test/v1',
            credential: { kind: 'api_key' },
            effort: 'medium',
            cacheLifetime: 'short',
          },
          contextWindow: 200_000,
        },
        send: () => Promise.reject(new Error('the scripted model sends nothing')),
        harness: () => scripted.provider,
      },
    },
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);
  onTestFinished(() => started.nixie.stop({ graceMs: 0 }));

  const tokens = readProbeTokens(probe);
  const you = started.nixie.you;

  const readTurnsEnded = async () => {
    const transcript = await you.act('agent.transcript', { threadID: CONVERSATION_THREAD_ID });

    invariant(transcript.kind === 'done', `the transcript read ended ${transcript.kind}`);

    return transcript.value.filter((entry) => entry.kind === 'turn-ended').length;
  };

  const readProbeActionID = async () => {
    const page = await you.act('kernel.activity', { newestFirst: true });

    invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

    const record = page.value.records.find((listed) => listed.operation === 'probe.read');

    invariant(record !== undefined, 'the conversation took no probe read');

    return record.id;
  };

  return {
    // Keeps the value as one of the probe's secrets, and returns its ref.
    put: (value: string) =>
      started.nixie.host.writePorts((wired) => tokens.put({ wired }, { value, label: 'the shed' })),

    // Has the conversation read the site with the secret, and returns what the action kept of the
    // reply.
    read: async (ref: string) => {
      scripted.push({ toolUses: [{ name: 'probe_read', input: { ref } }] }, { text: 'I read it.' });

      const endedBefore = await readTurnsEnded();
      const posted = await you.act('conversation.post', { text: 'Read the shed for me.' });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      await waitFor(async () => {
        invariant((await readTurnsEnded()) === endedBefore + 1, 'the turn has not ended');
      });

      return you.act('kernel.result', { actionID: await readProbeActionID() });
    },
  };
}

const REF = z.object({ ref: z.string() });

function buildProbeFeature(origin: string) {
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

        // The vault renews the grant before the read uses it.
        signIn: { tokenURL: `${origin}/token`, origins: [origin], clientID: 'nixie-shed' },
      }),
    },
  });

  const tokens = kit.uses.tokens;

  const read = kit.operation({
    description: 'Reads the test site with one of the probe secrets.',
    input: REF,
    output: z.object({ text: z.string() }),
    impact: () => ({
      changesData: false,
      undoable: true,
      destinations: [],
      contacts: [origin],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Read the shed.', fields: [] }),
    apply: (tx, input) => tx.send(input),
    send: {
      intent: REF,
      retry: { kind: 'repeatable' },
      waitMs: 4000,
      attempt: async (intent, context) => {
        const reply = await context.network.fetch(`${origin}/shed`, {
          secret: tokens.seal(intent.ref),
        });

        return reply.text();
      },
      record: (_tx, _intent, outcome) => {
        const text = outcome.kind === 'done' ? outcome.sent : null;
        const answer = text === null ? undefined : done({ text });

        return Promise.resolve(answer);
      },
    },
  });

  return { tokens, feature: kit.feature({ operations: { 'probe.read': read } }) };
}

function readProbeTokens(probe: ProbeFeature | null): ProbeFeature['tokens'] {
  invariant(probe !== null, 'the start built no probe feature');

  return probe.tokens;
}
