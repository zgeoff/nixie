import { statSync } from 'node:fs';
import { start } from '@heynixie/core';
import type { Actor, CallResult, Client, Failed, JsonValue, Running } from '@heynixie/core';
import { startONNXEncoder } from '@heynixie/encoder-onnx';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';
import { match } from 'ts-pattern';
import { buildNixieFeatures, nixieGrants, nixiePolicy } from './build-nixie-features.ts';
import type { NixieGrant, NixieHostPorts, NixieOperations } from './build-nixie-features.ts';
import type { NixieConfig, NixieDeps } from './nixie-config.ts';
import { openNixieKeyRing } from './open-nixie-key-ring.ts';

export type NixieClient = Client<Pick<NixieOperations, NixieGrant>>;

// A running host whose clients take their grants from the actor's role.
export type NixieRunning = Omit<Running<NixieOperations>, 'client'> & {
  readonly client: (actor: Actor) => NixieClient;
};

export type NixieStarted = NixieRunning | Failed;

// Starts the standard distribution on an installed store. A missing key, a store another process
// holds, or a store that is not installed fails the start before any feature runs. Start never
// creates the data file: a missing or empty file fails before the store opens, and stays as it was.
export async function startNixie(config: NixieConfig, deps: NixieDeps = {}): Promise<NixieStarted> {
  const issue = checkDataFile(config.dataPath);

  if (issue !== null) {
    return { kind: 'failed', step: 'check', error: issue, closed: [] };
  }

  const bound: { running: Running<NixieOperations> | null; assistant: Actor | null } = {
    running: null,
    assistant: null,
  };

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

    const keywordIndex = await scope.open('keyword-index', () => openKeywordIndex());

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
        ...(deps.model === undefined ? {} : { assistant: { model: deps.model, host } }),
      }),
      policy: deps.policy ?? nixiePolicy,
      ...(deps.clock ? { clock: deps.clock } : {}),
    };
  });

  if (started.kind === 'failed') {
    return started;
  }

  bound.running = started;
  bound.assistant = started.actors().find((actor) => actor.role === 'assistant') ?? null;

  return { ...started, client: (actor) => started.client(actor, readGrant(actor.role)) };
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

interface Bound {
  running: Running<NixieOperations> | null;
  assistant: Actor | null;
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
    readAssistantID: () => bound.assistant?.actorID ?? null,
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

function readGrant(role: string): readonly NixieGrant[] {
  return match(role)
    .returnType<readonly NixieGrant[]>()
    .with('owner', () => nixieGrants.owner)
    .with('assistant', () => nixieGrants.assistant)
    .otherwise(() => {
      throw new Error(`no grant for the role ${role}`);
    });
}
