import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { code } from '@heynixie/code';
import type { CodeOperations } from '@heynixie/code';
import { conversation } from '@heynixie/conversation';
import type { ConversationOperations } from '@heynixie/conversation';
import { install, start } from '@heynixie/core';
import type { Actor, CallContext, Client, EventEnvelope, Running, Store } from '@heynixie/core';
import { openLocalKeyRing } from '@heynixie/events';
import { seedDamagedAttachment, seedStaleProjections } from '@heynixie/events/test-utils';
import type { SandboxAdapter } from '@heynixie/sandbox';
import { setupTestSandboxes } from '@heynixie/sandbox/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';

const GRANTS = [
  'code.run',
  'code.read-file',
  'code.send-file',
  'code.forget',
  'conversation.read',
  'conversation.forget',
] as const;

type Operations = CodeOperations & ConversationOperations;

interface CreateGate {
  isHeld: boolean;
  readonly waiting: PromiseWithResolvers<void>[];
}

interface CodePlan {
  readonly dataPath: string;
  readonly keyRing: ReturnType<typeof openLocalKeyRing>;
  readonly sandboxes: SandboxAdapter;
  readonly image: string;
}

// The code and conversation features on a SQLite file in a fresh temp folder, with real Docker
// sandboxes that run execs as root, as the code image's VM does. A test can hold each sandbox
// create, so it can act between a run's prepare and its commit.
export async function startCode(image: string) {
  const folder = mkdtempSync(join(tmpdir(), 'code-testbed-'));
  const dataPath = join(folder, 'nixie.db');
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  const sandboxes = await setupTestSandboxes(() => ({ path: join(folder, 'tools.sock') }), {
    writablePaths: ['/work', '/opt/nixie'],
  });

  const gate: CreateGate = { isHeld: false, waiting: [] };
  const created: string[] = [];

  const plan: CodePlan = {
    dataPath,
    keyRing,
    sandboxes: gateCreates(sandboxes.adapter, gate, created),
    image,
  };

  const actors = installCode(plan);

  let running = await openRunning(plan);

  const clientFor = (
    actor: Actor,
    context?: CallContext,
  ): Client<Pick<Operations, (typeof GRANTS)[number]>> => running.client(actor, GRANTS, context);

  return {
    gate,
    created,
    owner: () => clientFor(actors.owner),
    assistant: (context?: CallContext) => clientFor(actors.assistant, context),
    readHistory: (): readonly EventEnvelope[] => running.history({ limit: 1000 }),

    // Stops, marks every projection stale, and starts, so start rebuilds each one from the log.
    rebuild: async () => {
      await running.stop();

      const store = openStore(dataPath);

      seedStaleProjections(store);

      store.close();

      running = await openRunning(plan);
    },

    // Stops, flips a bit of one stored file on disk, as a bad sector would, and starts again.
    damageStoredFile: async (file: string) => {
      await running.stop();

      const store = openStore(dataPath);

      seedDamagedAttachment(store, file);

      store.close();

      running = await openRunning(plan);
    },

    // Every file in the store's folder as text, for a check that some text is absent.
    readStoreText: (): string =>
      readdirSync(folder)
        .filter((name) => name.startsWith('nixie.db'))
        .map((name) => readFileSync(join(folder, name)).toString('latin1'))
        .join(''),
    stop: async () => {
      await running.stop();

      rmSync(folder, { recursive: true, force: true });
    },
  };
}

function gateCreates(adapter: SandboxAdapter, gate: CreateGate, created: string[]): SandboxAdapter {
  return {
    ...adapter,
    create: async (spec) => {
      if (gate.isHeld) {
        const waited = Promise.withResolvers<void>();

        gate.waiting.push(waited);

        await waited.promise;
      }

      const sandbox = await adapter.create(spec);

      created.push(sandbox.id);

      return sandbox;
    },
  };
}

function installCode(plan: CodePlan): { owner: Actor; assistant: Actor } {
  const store = openStore(plan.dataPath);

  const installed = install(
    { store, keyRing: plan.keyRing, clock: systemClock, features: buildFeatures(plan) },
    [{ role: 'owner' }, { role: 'assistant' }],
  );

  store.close();

  if (installed.kind !== 'installed') {
    throw new Error(`install refused: ${installed.reason}: ${installed.detail}`);
  }

  const [owner, assistant] = installed.actors;

  if (owner === undefined || assistant === undefined) {
    throw new Error('install made too few actors');
  }

  return { owner, assistant };
}

function openStore(dataPath: string): Store {
  const opened = openSqliteStore(dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`store at ${dataPath} did not open: ${opened.kind}`);
  }

  return opened.store;
}

// The public wiring a distribution copies: code hands each sent file to the conversation through
// the receiver it names, over the two packages' exported shapes only.
function buildFeatures(plan: CodePlan) {
  const inbox = conversation();

  return [
    inbox,
    code({
      sandboxes: plan.sandboxes,
      image: plan.image,
      clock: systemClock,
      receiveFile: inbox.receiveFrom('code'),
    }),
  ] as const;
}

async function openRunning(plan: CodePlan): Promise<Running<Operations>> {
  const started = await start(async (scope) => ({
    store: await scope.open('store', () => openStore(plan.dataPath)),
    keyRing: plan.keyRing,
    clock: systemClock,
    features: buildFeatures(plan),
    policy: Object.fromEntries(GRANTS.map((name) => [name, allowCall])),
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  return started;
}

function allowCall() {
  return { kind: 'allow' } as const;
}
