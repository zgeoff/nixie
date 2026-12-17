import { statSync } from 'node:fs';
import type { APIHandler } from '@heynixie/api';
import { start } from '@heynixie/core';
import type {
  Actor,
  CallContext,
  CallResult,
  Client,
  Failed,
  JsonValue,
  Running,
  Store,
} from '@heynixie/core';
import { startONNXEncoder } from '@heynixie/encoder-onnx';
import { buildReadHold } from '@heynixie/model-loop';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { createNixieAPI } from './api/create-nixie-api.ts';
import {
  buildNixieFeatures,
  nixieGrants,
  nixieHostGrant,
  pickNixieTools,
} from './build-nixie-features.ts';
import type {
  NixieGrant,
  NixieHostGrant,
  NixieHostPorts,
  NixieOperations,
} from './build-nixie-features.ts';
import { readNixiePrompt } from './instructions/read-nixie-prompt.ts';
import type { NixieConfig, NixieDeps } from './nixie-config.ts';
import { openNixieKeyRing } from './open-nixie-key-ring.ts';
import { buildNixiePolicy } from './rules/build-nixie-policy.ts';
import { serveNixie } from './serve/serve-nixie.ts';
import type { NixieServer } from './serve/serve-nixie.ts';
import { pickTaskGrant } from './tasks/pick-task-grant.ts';

export type NixieClient = Client<Pick<NixieOperations, NixieGrant>>;

export type NixieHostClient = Client<Pick<NixieOperations, NixieHostGrant>>;

// A running host whose clients take their grants from the actor's role. The host client speaks
// for the owner with the operator's grant, for commands run on the host only.
export type NixieRunning = Omit<Running<NixieOperations>, 'client'> & {
  // context names the task or job the client's calls run for, which the owner's rules can read.
  readonly client: (actor: Actor, context?: CallContext) => NixieClient;
  readonly hostClient: () => NixieHostClient;

  // Where the API and the web client listen, or null when the host runs headless.
  readonly url: string | null;

  // What start read past, such as a definitions setting this release doesn't apply.
  readonly warnings: readonly string[];
};

export type NixieStarted = NixieRunning | Failed;

interface Bound {
  running: Running<NixieOperations> | null;
  assistant: Actor | null;

  // The served API, whose live stream gets the model's updates; null while headless or stopped.
  api: APIHandler | null;
}

// Starts the standard distribution on an installed store. A missing key, a store another process
// holds, or a store that is not installed fails the start before any feature runs. Start never
// creates the data file: a missing or empty file fails before the store opens, and stays as it was.
export async function startNixie(config: NixieConfig, deps: NixieDeps = {}): Promise<NixieStarted> {
  const issue = checkDataFile(config.dataPath);

  if (issue !== null) {
    return { kind: 'failed', step: 'check', error: issue, closed: [] };
  }

  const prompt =
    deps.model === undefined
      ? null
      : await readNixiePrompt(
          config.definitionsDir,
          config.ownerName,
          pickNixieTools(deps.code !== undefined).conversation.map((spec) => spec.name),
        );

  if (prompt?.kind === 'refused') {
    return { kind: 'failed', step: 'check', error: `definitions: ${prompt.detail}`, closed: [] };
  }

  const bound: Bound = { running: null, assistant: null, api: null };
  const host = buildHostPorts(bound);

  const started = await start(async (scope) => {
    const opened = openNixieKeyRing(config.rootKeyPath);

    if (opened.kind === 'refused') {
      throw new Error(`${opened.reason}: ${opened.detail}`);
    }

    const store = await scope.open('store', () => {
      const result = openSqliteStore(config.dataPath);

      if (result.kind !== 'opened') {
        throw new Error(`store-${result.kind}: ${result.path}`);
      }

      return result.store;
    });

    if (deps.claimSandboxes !== undefined) {
      const installationID = readInstallationID(store);

      if (installationID !== null) {
        await deps.claimSandboxes(installationID);
      }
    }

    const keywordIndex = await scope.open('keyword-index', () => openKeywordIndex());

    // Core names the owner only once start returns, but each worker's first pass runs inside start,
    // so the owner's ID comes from the store itself.
    const ownerID = readOwnerID(store);
    const encoderDir = config.encoderDir;

    const encoder =
      encoderDir === undefined
        ? undefined
        : await scope.open('encoder', () => startONNXEncoder(encoderDir));

    return {
      store,
      keyRing: opened.keyRing,
      features: buildNixieFeatures({
        keywordIndex,
        ...(encoder === undefined ? {} : { encoder }),
        ...(deps.model === undefined || prompt === null
          ? {}
          : {
              assistant: {
                model: deps.model,
                system: prompt.system,
                renderTaskSystem: prompt.renderTaskSystem,
                host,
                ...(config.wakeAfterMs === undefined ? {} : { wakeAfterMs: config.wakeAfterMs }),
              },
            }),
        ...(config.ownerZone === undefined ? {} : { ownerZone: config.ownerZone }),
        ...(ownerID === null ? {} : { ownerID }),
        ...(prompt === null ? {} : { skills: prompt.skills }),
        ...(deps.code === undefined
          ? {}
          : { code: { ...deps.code, clock: deps.clock ?? systemClock } }),
      }),
      policy: deps.policy ?? buildNixiePolicy(config.rules ?? []),
      clock: deps.clock ?? systemClock,
    };
  });

  if (started.kind === 'failed') {
    return started;
  }

  bound.running = started;
  bound.assistant = started.actors().find((actor) => actor.role === 'assistant') ?? null;

  const owner = started.actors().find((actor) => actor.role === 'owner');

  invariant(owner !== undefined, 'an installed store has an owner');

  const running: NixieRunning = {
    ...started,
    client: (actor, context) => started.client(actor, readGrant(actor.role), context),
    hostClient: () => started.client(owner, nixieHostGrant),
    url: null,
    warnings: (prompt?.warnings ?? []).map((warning) => `definitions: ${warning}`),
  };

  if (config.serve === undefined) {
    return running;
  }

  const served = startServer(running, {
    port: config.serve.port,
    ...(config.serve.webDir === undefined ? {} : { webDir: config.serve.webDir }),
  });

  if (served.kind === 'failed') {
    const stopped = await started.stop();

    return { kind: 'failed', step: 'check', error: served.error, closed: stopped.closed };
  }

  const server = served.server;

  bound.api = served.api;

  return {
    ...running,
    url: server.url,
    stop: async () => {
      bound.api = null;

      await server.stop();

      return started.stop();
    },
  };
}

function checkDataFile(dataPath: string): string | null {
  const stats = statSync(dataPath, { throwIfNoEntry: false });

  if (stats === undefined) {
    return `not-installed: no store at ${dataPath}; run nixie install first`;
  }

  if (stats.size === 0) {
    return `partial: the file at ${dataPath} is empty, left by an install or import that stopped part way; move the file aside and check what it holds before you run again`;
  }

  return null;
}

// The assistant's clients. Until the host has started, every call comes back stopped, and the
// caller retries on its next pass.
function buildHostPorts(bound: Bound): NixieHostPorts {
  const stopped = { kind: 'stopped' } as const;

  return {
    dispatch: (name, input) =>
      bound.running === null || bound.assistant === null
        ? Promise.resolve(stopped)
        : toUntypedCall(bound.running.client(bound.assistant, nixieGrants.assistant))(name, input),
    dispatchFor: (operations, context) => {
      const grant = pickTaskGrant(operations);

      return (name, input) =>
        bound.running === null || bound.assistant === null
          ? Promise.resolve(stopped)
          : toUntypedCall(bound.running.client(bound.assistant, grant, context))(name, input);
    },
    readMessages: (input) =>
      bound.running === null || bound.assistant === null
        ? Promise.resolve(stopped)
        : bound.running
            .client(bound.assistant, ['conversation.read'])
            .call('conversation.read', input),
    callContext: (input) =>
      bound.running === null || bound.assistant === null
        ? Promise.resolve(stopped)
        : bound.running.client(bound.assistant, ['memory.context']).call('memory.context', input),
    callSkillsList: () =>
      bound.running === null || bound.assistant === null
        ? Promise.resolve(stopped)
        : bound.running.client(bound.assistant, ['skills.list']).call('skills.list', {}),
    readAssistantID: () => bound.assistant?.actorID ?? null,
    writeUpdate: (update) => {
      bound.api?.writeUpdate(update);
    },
    readHold: buildReadHold(() => bound.running),
  };
}

type UntypedCall = (operation: string, input: JsonValue) => Promise<CallResult<unknown>>;

interface UntypedClient {
  readonly call: UntypedCall;
}

// The loop names operations as strings it read from the model, and core parses each input, so the
// assistant's client is called untyped here.
function toUntypedCall<Ops>(client: Client<Ops>): UntypedCall;

function toUntypedCall(client: UntypedClient): UntypedCall {
  return client.call;
}

// The ID of an active installation, read before core checks the store. Null for any other store,
// such as a partial one, so core's check refuses it with its own reason.
function readInstallationID(store: Store): string | null {
  return store.transaction((sql) => {
    const hasTable = store
      .readCatalog(sql)
      .some((entry) => entry.type === 'table' && entry.name === 'core_installation');

    if (!hasTable) {
      return null;
    }

    const row = sql.get(
      'SELECT installation_id FROM core_installation WHERE activated_at_ms IS NOT NULL',
    );

    const installationID = row?.['installation_id'];

    return typeof installationID === 'string' ? installationID : null;
  });
}

function readOwnerID(store: Store): string | null {
  const row = store.transaction((sql) =>
    sql.get("SELECT actor_id FROM core_actors WHERE role = 'owner' LIMIT 1"),
  );

  const ownerID = row?.['actor_id'];

  return typeof ownerID === 'string' ? ownerID : null;
}

function readGrant(role: string): readonly NixieGrant[] {
  return match(role)
    .returnType<readonly NixieGrant[]>()
    .with('owner', () => nixieGrants.owner)
    .with('assistant', () => nixieGrants.assistant)
    .otherwise(() => {
      throw new Error(`no grant for the role ${role}`);
    });
}

interface ServerPlan {
  readonly webDir?: string;
  readonly port: number;
}

type ServerStarted =
  | { readonly kind: 'serving'; readonly server: NixieServer; readonly api: APIHandler }
  | { readonly kind: 'failed'; readonly error: string };

// A port another process holds fails the start, and the host stops again.
function startServer(running: NixieRunning, plan: ServerPlan): ServerStarted {
  const api = createNixieAPI(running);

  try {
    const server = serveNixie({
      api,
      port: plan.port,
      ...(plan.webDir === undefined ? {} : { webDir: plan.webDir }),
    });

    return { kind: 'serving', server, api };
  } catch (error) {
    return { kind: 'failed', error: `serve-port: port ${String(plan.port)}: ${String(error)}` };
  }
}
