import { conversation } from '@heynixie/conversation';
import type { KeyRing, Store } from '@heynixie/core';
import { install, start } from '@heynixie/core';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';

export interface AloneOptions {
  readonly dataPath: string;
  readonly keyRing: KeyRing;
}

// Installs and starts conversation as the only feature, with no sender wired to it.
export async function startConversationAlone(options: AloneOptions) {
  const store = openStore(options.dataPath);

  const installed = install(
    { store, keyRing: options.keyRing, features: [conversation()], clock: systemClock },
    [{ role: 'owner' }],
  );

  store.close();

  if (installed.kind !== 'installed') {
    throw new Error(`install refused: ${installed.reason}: ${installed.detail}`);
  }

  const started = await start(async (scope) => ({
    store: await scope.open('store', () => openStore(options.dataPath)),
    keyRing: options.keyRing,
    features: [conversation()] as const,
    clock: systemClock,
    policy: {
      'conversation.post': allow,
      'conversation.read': allow,
      'conversation.forget': allow,
    },
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  return { running: started, owners: installed.actors };
}

function openStore(dataPath: string): Store {
  const opened = openSqliteStore(dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`store at ${dataPath} did not open: ${opened.kind}`);
  }

  return opened.store;
}

function allow() {
  return { kind: 'allow' } as const;
}
