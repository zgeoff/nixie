import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CopyLimits, SendOut } from '@heynixie/agent';
import { createStoreStorage, files } from '@heynixie/files';
import { startHost } from '@heynixie/kernel';
import {
  anthropicKey,
  chatgptPlan,
  claudePlan,
  inProcessHarness,
  openRouter,
  openaiKey,
} from '@heynixie/model-provider';
import { buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { ScriptedAnswer } from '@heynixie/model-provider/test-utils';
import { secrets, withKeys } from '@heynixie/secrets';
import type { Network } from '@heynixie/secrets';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildNixieSetUp } from '../../start/build-nixie-set-up.ts';
import { openNixieInstallation } from '../../start/open-nixie-installation.ts';
import { openNixieKeyRing } from '../../start/open-nixie-key-ring.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';

export interface TwoModelsOptions {
  // What each provider answers, in order. claude stands for every address but OpenAI's plan.
  readonly claude: readonly ScriptedAnswer[];
  readonly chatgpt: readonly ScriptedAnswer[];

  // What the plan's sign-in service answers a renewal.
  readonly renewal: () => { readonly status: number; readonly body: object };
  readonly copies?: CopyLimits;

  // The key that the deployment's settings hold for the Anthropic API. Left out, the test's user pastes
  // one.
  readonly readKey?: () => Promise<string>;
}

// The standard distribution with the five providers, the conversation on one's API key and tasks on another's
// plan. The harness gets a way out, never a key, and every address is the real one, answered here.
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

  // What the stand-in gives the next sign-in. It accepts each code at once.
  const openAI = { refreshToken: 'refresh-marrow-1' };
  const renewals: { readonly type: string | null; readonly body: unknown }[] = [];

  const sendOutside: SendOut = async (url, init) => {
    const origin = new URL(url).origin;

    if (origin === 'https://auth.openai.com') {
      const request = new Request(url, init);

      if (request.headers.get('content-type') !== 'application/json') {
        return Response.json(buildTokens(openAI.refreshToken));
      }

      if (url.includes('/deviceauth/')) {
        return url.endsWith('/usercode')
          ? Response.json({ device_auth_id: 'device-1', user_code: 'BEAN-1', interval: 1 })
          : Response.json({ authorization_code: 'approval-1', code_verifier: 'verifier-1' });
      }

      const body: unknown = await request.json();

      renewals.push({ type: request.headers.get('content-type'), body });

      const answer = options.renewal();

      return Response.json(answer.body, { status: answer.status });
    }

    return origin === 'https://chatgpt.com' ? chatgpt.send(url, init) : claude.send(url, init);
  };

  const network: Network = {
    fetch: sendOutside,
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  const vault = secrets({ send: network.fetch });
  const web = withKeys(network, vault.keys);
  const deps = { clock: systemClock, ids: systemIDs };

  const installation = await openNixieInstallation(
    opened.store,
    key.keyRing,
    { mode: 'start' },
    deps,
  );

  invariant(installation.kind === 'opened', 'the installation did not open');

  const nixie = buildNixieSetUp(installation, config, {
    ...deps,
    ...(options.copies === undefined ? {} : { copies: options.copies }),
    model: {
      providers: [claudePlan(), chatgptPlan(), openRouter(), anthropicKey(), openaiKey()],
      fetch: web.fetch,
      makeProvider: inProcessHarness,
      ...(options.readKey === undefined
        ? {}
        : {
            first: {
              choice: {
                provider: 'anthropic-key',
                model: 'claude-haiku-5-5',
                effort: 'medium',
              },
              readKey: options.readKey,
            },
          }),
    },
  });

  const keeping = files({
    storage: createStoreStorage(opened.store),
    userID: nixie.actors.owner.id,
    threadType: 'threads.thread',
    uploads: [],
  });

  const started = await startHost(installation, {
    ...nixie.setUp,
    services: [...nixie.setUp.services, vault, keeping],
    capabilities: {
      rows: [...nixie.capabilities.rows, ...Object.keys(keeping.owner.operations)],
    },
    scrubText: vault.scrubText,
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  onTestFinished(async () => {
    await started.host.stop();
  });

  const you = started.host.capability(nixie.actors.owner, [
    'conversation.post',
    'conversation.read',
    'conversation.forget',
    'agent.transcript',
    'kernel.activity',
    'models.choose',
    'models.connect',
    'models.disconnect',
    'models.read',
    'tasks.start',
  ]);

  if (options.readKey === undefined) {
    await you.act('models.connect', { provider: 'anthropic-key', key: 'claude-key-leek' });

    await you.act('models.choose', {
      conversation: { provider: 'anthropic-key', model: 'claude-haiku-5-5' },
    });
  }

  await you.act('models.choose', { task: { provider: 'chatgpt-plan', model: 'gpt-6.2-sol' } });

  // Presses the button, as the page does, and waits until it shows who signed in.
  const signIn = async (refreshToken: string) => {
    openAI.refreshToken = refreshToken;

    await you.act('models.connect', { provider: 'chatgpt-plan' });

    await waitFor(async () => {
      const read = await you.act('models.read', {});

      invariant(
        read.kind === 'done' &&
          read.value.providers.find((provider) => provider.id === 'chatgpt-plan')?.state ===
            'connected',
        'the page shows the sign-in',
      );
    });
  };

  await signIn('refresh-marrow-1');

  return {
    you,

    // Asks on the role's own thread, and returns its ID.
    ask: async (role: string, text: string) => {
      if (role === 'conversation') {
        await you.act('conversation.post', { text });

        return 'conversation';
      }

      const task = await you.act('tasks.start', { name: 'Beans', brief: text });

      invariant(task.kind === 'done', 'the task started');

      return `tasks/${task.value.taskID}`;
    },
    readTranscript: async (threadID: string) => {
      const transcript = await you.act('agent.transcript', { threadID });

      invariant(transcript.kind === 'done', 'the transcript read');

      return transcript.value;
    },
    claude: claude.requests,
    chatgpt: chatgpt.requests,
    renewals,
    readFile: keeping.web.readOpened,
    signIn,
  };
}

function logError(error: unknown): void {
  console.error(error);
}

// Who signed in, as OpenAI's own token says it.
function buildTokens(refreshToken: string) {
  const claims = {
    email: 'ada@orchard.test',
    'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' },
  };

  return {
    id_token: `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`,
    refresh_token: refreshToken,
  };
}
