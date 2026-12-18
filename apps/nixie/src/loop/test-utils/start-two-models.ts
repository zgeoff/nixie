import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SendOut } from '@heynixie/agent';
import { createStoreStorage, files } from '@heynixie/files';
import { defineFeature, startHost } from '@heynixie/kernel';
import type { CopyLimits } from '@heynixie/model-loop';
import { CREDENTIAL_STAND_IN, inProcessHarness } from '@heynixie/model-provider';
import type { ProviderProfile } from '@heynixie/model-provider';
import { buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { ScriptedAnswer } from '@heynixie/model-provider/test-utils';
import { SecretRefusedError, secret, secrets, withKeys } from '@heynixie/secrets';
import type { Network } from '@heynixie/secrets';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildNixieHostPlan } from '../../start/build-nixie-host-plan.ts';
import { openNixieKeyRing } from '../../start/open-nixie-key-ring.ts';
import { pickNixieActors } from '../../start/pick-nixie-actors.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';

export interface TwoModelsOptions {
  // What each provider answers, in order.
  readonly claude: readonly ScriptedAnswer[];
  readonly chatgpt: readonly ScriptedAnswer[];

  // What the plan's sign-in service answers a renewal.
  readonly renewal: { readonly status: number; readonly body: object };
  readonly copies?: CopyLimits;
}

const CLAUDE: ProviderProfile = {
  api: 'anthropic-messages',
  model: 'claude-haiku-5-5',
  baseURL: 'https://claude.test',
  credential: { kind: 'api_key' },
  effort: 'medium',
  cacheLifetime: 'short',
};

const CHATGPT: ProviderProfile = {
  api: 'openai-responses',
  model: 'gpt-6.2-sol',
  baseURL: 'https://chatgpt.test/backend-api',
  credential: { kind: 'chatgpt_plan', accountID: 'acct-garden-1', planType: 'plus' },
  effort: 'medium',
  cacheLifetime: 'short',
};

// The standard distribution with the conversation on one provider's API key and tasks on another
// provider's plan. One feature holds both credentials, and the harness gets a way out, never a key.
export async function startTwoModels(options: TwoModelsOptions) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-models-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const config = { ...(await writeInstalledStore(folder)), zone: 'UTC' };
  const key = openNixieKeyRing(config.rootKeyPath);

  const opened = await openSqliteStore(config.dataPath, { onCommitHookError: logError });

  invariant(key.kind === 'opened' && opened.kind === 'opened', 'the installed store opens');

  const claude = buildScriptedFetch(options.claude);
  const chatgpt = buildScriptedFetch(options.chatgpt);
  const renewals: { readonly type: string | null; readonly body: unknown }[] = [];

  const sendOutside: SendOut = async (url, init) => {
    const origin = new URL(url).origin;

    if (origin === 'https://auth.test') {
      const request = new Request(url, init);

      const body: unknown = await request.json();

      renewals.push({ type: request.headers.get('content-type'), body });

      return Response.json(options.renewal.body, { status: options.renewal.status });
    }

    return origin === 'https://claude.test' ? claude.send(url, init) : chatgpt.send(url, init);
  };

  const network: Network = {
    fetch: sendOutside,
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  const vault = secrets({ send: network.fetch });
  const web = withKeys(network, vault.keys);
  const holder = buildHolder();

  const refs = new Map<string, string>();

  const nixie = buildNixieHostPlan(opened.store, key.keyRing, config, {
    clock: systemClock,
    ids: systemIDs,
    ...(options.copies === undefined ? {} : { copies: options.copies }),
    model: {
      bootstrap: { profile: CLAUDE, contextWindow: 200_000 },

      // models.set-profile keeps every profile on one provider today, so the name stands for each.
      makeProvider: (profile, send) => inProcessHarness(pickProfile(profile), send),
      sendFor: (profile) => {
        const picked = pickProfile(profile);
        const held = picked === CLAUDE ? holder.claude : holder.chatgpt;

        return makeAnsweredSend((url, init) =>
          web.fetch(url, { ...init, key: held.key(refs.get(picked.model) ?? '') }),
        );
      },
    },
  });

  const keeping = files({
    storage: createStoreStorage(opened.store),
    get userID() {
      return nixie.built.assistant.readActorIDs().owner;
    },
    threadType: 'threads.thread',
    uploads: [],
  });

  const started = await startHost(
    {
      ...nixie.plan,
      services: [...(nixie.plan.services ?? []), vault, keeping],
      features: [...nixie.plan.features, holder.feature],
      bind: (host) => {
        nixie.plan.bind(host);
      },
    },
    { mode: 'start' },
  );

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  onTestFinished(async () => {
    await started.host.stop();
  });

  await started.host.writePorts(async (wired) => {
    const tx = { wired };

    const api = await holder.claude.put(tx, { value: 'claude-key-leek', label: 'Claude' });
    const plan = await holder.chatgpt.put(tx, { value: 'refresh-marrow-1', label: 'ChatGPT' });

    refs.set(CLAUDE.model, api);
    refs.set(CHATGPT.model, plan);
  });

  const you = started.host.capability(pickNixieActors(started.host.actors).owner, [
    'conversation.post',
    'conversation.read',
    'conversation.forget',
    'loop.transcript',
    'models.set-profile',
    'models.set-roles',
    'tasks.start',
  ]);

  await you.act('models.set-profile', {
    profileID: 'plan',
    model: CHATGPT.model,
    effort: 'medium',
    contextWindow: 200_000,
    prices: null,
  });

  await you.act('models.set-roles', { task: 'plan' });

  return {
    you,
    claude: claude.requests,
    chatgpt: chatgpt.requests,
    renewals,
    readFile: keeping.web.readOpened,
  };
}

function logError(error: unknown): void {
  console.error(error);
}

// The feature that owns the model profiles would hold these.
function buildHolder() {
  const kit = defineFeature<object>()({
    name: 'holder',
    subjects: {},
    migrations: [],
    uses: {
      claude: secret({
        type: 'claude',
        sites: {
          origins: ['https://claude.test'],
          methods: ['POST'],
          placement: { kind: 'stand-in', header: 'x-api-key', standIn: CREDENTIAL_STAND_IN },
        },
      }),
      chatgpt: secret({
        type: 'chatgpt',
        sites: {
          origins: ['https://chatgpt.test'],
          methods: ['POST'],
          placement: {
            kind: 'stand-in',
            header: 'authorization',
            standIn: CREDENTIAL_STAND_IN,
            scheme: 'bearer',
          },
        },
        signIn: {
          tokenURL: 'https://auth.test/oauth/token',
          origins: ['https://auth.test'],
          clientID: 'app-garden',
          format: 'json',
        },
      }),
    },
  });

  return {
    claude: kit.uses.claude,
    chatgpt: kit.uses.chatgpt,
    feature: kit.feature({ operations: {} }),
  };
}

function pickProfile(profile: ProviderProfile): ProviderProfile {
  return profile.model === CHATGPT.model ? CHATGPT : CLAUDE;
}

// A refusal that only the user can end reads as a 401, which every harness reports as a sign-in
// that failed, so the loop asks the user and stops trying. Anything else may pass later.
function makeAnsweredSend(send: SendOut): SendOut {
  return async (url, init) => {
    try {
      return await send(url, init);
    } catch (error) {
      if (!(error instanceof SecretRefusedError)) {
        throw error;
      }

      const body = { error: { type: 'authentication_error', message: error.message } };

      return Response.json(body, { status: error.canClear ? 503 : 401 });
    }
  };
}
