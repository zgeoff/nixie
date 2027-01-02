import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { FileStorage } from '@heynixie/files';
import { createLiveFeeds } from '@heynixie/http-surface';
import { readSocketPath, serveStarting } from '@heynixie/local-server';
import { createAnthropicKey } from '@heynixie/model-provider';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { Clock } from '@zgeoff/std';
import { registerTestCleanup } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { openHostCommands } from '../../host/open-host-commands.ts';
import { serveWeb } from '../../serve/serve-web.ts';
import { buildJourneyClock } from '../../test-utils/build-journey-clock.ts';
import { postTestMessage } from '../../test-utils/post-test-message.ts';
import { readGuestProgram } from '../../test-utils/read-guest-program.ts';
import { readTestMessages } from '../../test-utils/read-test-messages.ts';
import type { InstalledStore } from '../../test-utils/write-installed-store.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import type { NixieModelPorts } from '../open-nixie-model.ts';
import { openNixieModel } from '../open-nixie-model.ts';
import { pickModelSettings } from '../pick-model-settings.ts';
import { pickNetworkSettings } from '../pick-network-settings.ts';
import type { NixieStartDeps } from '../start-nixie-host.ts';
import { systemIDs } from '../system-ids.ts';
import { startInlineNixie } from './start-inline-nixie.ts';

export interface ModelHostPlan {
  // The store of a host that stopped, for a restart. Left out, a new one.
  readonly store?: InstalledStore;
  readonly runtime: SandboxRuntime;

  // Where the provider answers, such as a scripted model API on a local port.
  readonly baseURL: string;

  // Where a second provider answers, the shed, which has a key of its own and runs claude-sonnet-5-5.
  // Left out, there is only the model at home.
  readonly shedURL?: string;

  // Starts with no model chosen and the shed available to connect.
  readonly isNew?: true;

  // The web client's build, which nixie then serves on a free port. Left out, it serves nothing.
  readonly webDir?: string;

  // Where the copies of the requests go. Left out, nixie offers none.
  readonly requestCopyStorage?: FileStorage;

  // Makes the network of the start. Left out, the real one.
  readonly openNetwork?: NixieStartDeps['openNetwork'];

  // Left out, the guest the release build writes.
  readonly readGuestScript?: NixieModelPorts['readGuestScript'];
}

// Starts nixie with loopback model providers whose requests go out from the given runtime.
export async function startModelHost(plan: ModelHostPlan) {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-model-'));

  const stack = new AsyncDisposableStack();

  registerTestCleanup(() => stack.disposeAsync());

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const store = await (plan.store ?? writeInstalledStore(folder));

  const clock = buildJourneyClock(Date.now());

  const mountedSecrets = new Set<string>();

  const logLines: string[] = [];
  const homeModel = 'claude-haiku-5-5';

  const providers = [
    ...(plan.isNew === true
      ? []
      : [buildPastedProvider('home', 'Test model', plan.baseURL, homeModel)]),
    ...(plan.shedURL === undefined
      ? []
      : [buildPastedProvider('shed', 'The shed', plan.shedURL, 'claude-sonnet-5-5')]),
  ];

  const settings = pickModelSettings({
    NIXIE_OWNER_ZONE: 'UTC',
    NIXIE_IMPD_URL: 'http://127.0.0.1:9',
    NIXIE_IMPD_TOKEN_PATH: join(folder, 'impd.token'),
    NIXIE_MODEL_IMAGE: TEST_IMAGE,
  });

  invariant(settings.kind === 'set', 'the tests configure the sandbox runtime');

  const opened = await openNixieModel(settings.settings, {
    // only impd holds an image under nixie's name for it
    openRuntime: (_settings, images) =>
      Promise.resolve({
        ...plan.runtime,
        create: (id, spec, answer) =>
          plan.runtime.create(id, { ...spec, image: images.model.ref }, answer),
      }),
    readGuestScript: plan.readGuestScript ?? readGuestProgram,
    mounted: { readText: (path) => readFile(path, 'utf8'), secrets: mountedSecrets },
    ...(providers.length === 0
      ? {}
      : {
          model: {
            providers,
            ...(plan.isNew === true
              ? {}
              : { first: { choice: { provider: 'home', model: homeModel, effort: 'medium' } } }),
          },
        }),
  });

  const web =
    plan.webDir === undefined
      ? null
      : await serveClient({ store, clock, webDir: plan.webDir, stack });

  const started = await startInlineNixie(
    { ...store, homeZone: 'UTC' },
    {
      ...opened,
      ...(web === null
        ? {}
        : { origin: web.url, live: web.live, readLastShownAtMs: web.live.readLastShownAtMs }),
      networkSettings: pickNetworkSettings({
        NIXIE_LOCAL_ORIGINS: providers.map((provider) => provider.reaches.origin),
      }),
      mountedSecrets,
      ...(plan.openNetwork === undefined ? {} : { openNetwork: plan.openNetwork }),
      ...(plan.requestCopyStorage === undefined
        ? {}
        : {
            requestCopies: {
              storage: plan.requestCopyStorage,
              startsOn: false,
              days: 7,
              bytes: 1024 ** 3,
            },
          }),
      clock,
      ids: systemIDs,
      log: (event, fields) => {
        logLines.push(JSON.stringify([event, fields]));

        throwHookFailure(event, fields);
      },
    },
  );

  invariant(started.kind === 'started', `start refused: ${JSON.stringify(started)}`);

  const stopped: { done: Promise<unknown> | null } = { done: null };

  const stop = async (): Promise<void> => {
    stopped.done ??= started.nixie.stop({ graceMs: 0 });

    await stopped.done;
  };

  stack.defer(stop);

  const you = started.nixie.you;

  const accounts = new Map<string, string>();

  const account = (provider: string) => {
    const connectionID = accounts.get(provider);

    invariant(connectionID !== undefined);

    return connectionID;
  };

  const connect = async (provider: string, key: string) => {
    const saved = await you.act('models.connect', { provider, key, label: provider });

    invariant(saved.kind === 'done', `the connection ended ${saved.kind}`);

    const connectionID = saved.value.connectionID;

    const allowed = await you.act('models.allow', { connectionID, purpose: 'conversation' });

    invariant(allowed.kind === 'done', `permission ended ${allowed.kind}`);

    accounts.set(provider, connectionID);

    return connectionID;
  };

  const replace = (provider: string, key: string, expectedRevision: number) =>
    you.act('models.replace', {
      connectionID: account(provider),
      key,
      expectedRevision,
      sameAccount: true,
    });

  if (plan.isNew !== true && plan.store === undefined) {
    const connectionID = await connect('home', 'orchard-secret-key');

    const choice = await you.act('models.choose', {
      conversation: { connectionID, provider: 'home', model: homeModel, effort: 'medium' },
    });

    invariant(choice.kind === 'done');

    if (plan.shedURL !== undefined) {
      await connect('shed', 'shed-secret-key');
    }
  }

  web?.listening.attach({
    web: serveWeb(started.nixie, { clock, log: started.nixie.log, live: web.live }),
    health: started.nixie.health.status,
    commands: openHostCommands(started.nixie, () =>
      Promise.reject(new Error('this nixie takes no backup')),
    ),
  });

  return {
    store,
    stop,
    you,
    connect,
    replace,
    account,
    logLines,
    clock,
    url: web?.url ?? '',

    // What the pages of the web client show, or null when it serves nothing.
    live: web?.live ?? null,
    issueCode: async () => {
      const issued = await started.nixie.hostCommands.act('devices.issue-operator-code', {});

      invariant(issued.kind === 'done', `the code ended ${issued.kind}`);

      return issued.value.code;
    },
    downloads: started.nixie.downloads,
    readPreviews: () => started.nixie.readCurrentPreviews(),
    readRetryWait: async () => {
      const previews = await started.nixie.readCurrentPreviews();

      return previews.find((preview) => preview.kind === 'retry-wait') ?? null;
    },
    post: async (text: string) => {
      const posted = await postTestMessage(you, { message: text });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      return posted.value.messageID;
    },
    readTexts: async () => {
      const read = await readTestMessages(you);

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value.map((message) => message.text);
    },
    readTranscript: async () => {
      const read = await you.act('agent.transcript', { threadID: CONVERSATION_THREAD_ID });

      invariant(read.kind === 'done', `the transcript read ended ${read.kind}`);

      return read.value;
    },
  };
}

function buildPastedProvider(id: string, name: string, baseURL: string, model: string) {
  const provider = createAnthropicKey();

  const url = new URL(baseURL);

  const path = url.pathname.replace(/\/+$/u, '');

  invariant(url.hostname === '127.0.0.1', 'the scripted model listens on loopback');

  return {
    ...provider,
    id,
    name,
    reaches: { origin: url.origin },
    models: provider.models.filter((listed) => listed.id === model),
    connect: {
      ...provider.connect,
      sites: { ...provider.connect.sites, origins: [url.origin], paths: [`${path}/v1/messages`] },
    },
    buildProfile: (...args: Parameters<typeof provider.buildProfile>) => ({
      ...provider.buildProfile(...args),
      baseURL,
    }),
  };
}

interface ClientPlan {
  readonly store: InstalledStore;
  readonly clock: Clock;
  readonly webDir: string;
  readonly stack: AsyncDisposableStack;
}

// Serves the web client's build on a free port before the host starts, as nixie start does.
async function serveClient(plan: ClientPlan) {
  const served = await serveStarting({
    listen: { hostname: '127.0.0.1', port: 0 },
    webDir: plan.webDir,
    socketPath: readSocketPath(plan.store.dataPath),
    clock: plan.clock,
    log: throwHookFailure,
  });

  invariant(served.kind === 'serving', `the server refused: ${JSON.stringify(served)}`);

  const listening = served.listening;

  plan.stack.defer(() => listening.stop());

  return {
    listening,
    url: `http://localhost:${String(listening.port)}`,
    live: createLiveFeeds({ clock: plan.clock, ids: systemIDs, log: throwHookFailure }),
  };
}
