import { start } from '@heynixie/core';
import type { Actor, Client, Failed, Running } from '@heynixie/core';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { match } from 'ts-pattern';
import { buildNixieFeatures, nixieGrants, nixiePolicy } from './build-nixie-features.ts';
import type { NixieGrant, NixieOperations } from './build-nixie-features.ts';
import type { NixieConfig, NixieDeps } from './nixie-config.ts';
import { openNixieKeyRing } from './open-nixie-key-ring.ts';

export type NixieClient = Client<Pick<NixieOperations, NixieGrant>>;

// A running host whose clients take their grants from the actor's role.
export type NixieRunning = Omit<Running<NixieOperations>, 'client'> & {
  readonly client: (actor: Actor) => NixieClient;
};

export type NixieStarted = NixieRunning | Failed;

// Starts the standard distribution on an installed store. A missing key, a store another process
// holds, or a store that is not installed fails the start before any feature runs.
export async function startNixie(config: NixieConfig, deps: NixieDeps = {}): Promise<NixieStarted> {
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

    return {
      store,
      keyRing: opened.keyRing,
      features: buildNixieFeatures(),
      policy: deps.policy ?? nixiePolicy,
      ...(deps.clock ? { clock: deps.clock } : {}),
    };
  });

  if (started.kind === 'failed') {
    return started;
  }

  return { ...started, client: (actor) => started.client(actor, readGrant(actor.role)) };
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
