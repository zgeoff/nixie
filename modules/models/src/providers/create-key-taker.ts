import type { WorkerContext, WriteTx } from '@heynixie/kernel';
import { PROVIDER_KINDS } from '../constants.ts';
import type { FirstModel, KeySource, ModelsDeps, ModelsScope, Provider } from '../types.ts';
import { readConnection } from './read-connection.ts';
import type { Connection } from './read-connection.ts';
import { writeConnected } from './write-connected.ts';
import { writeProviderEvent } from './write-provider-event.ts';

export interface KeyTaker {
  // Whether the deployment holds any key.
  readonly hasSources: boolean;
  readonly takeKeys: (context: WorkerContext<ModelsScope>) => Promise<void>;

  // Resolves once the first round has ended, even one that could take no key. Resolves at once when the
  // deployment holds no key.
  readonly waitForFirstRound: () => Promise<void>;

  // What the user reads of a key that can't be read now, or null while each one can.
  readonly checkFiles: () => Promise<string | null>;
}

// Keeps the keys that the deployment holds in files. It takes each file's key once, and again only
// when the file changes.
export function createKeyTaker<Profile>(deps: ModelsDeps<Profile>): KeyTaker {
  const sources = collectSources(deps.providers, deps.first);
  const firstRound = Promise.withResolvers<void>();

  if (sources.length === 0) {
    firstRound.resolve();
  }

  return {
    hasSources: sources.length > 0,
    takeKeys: async (context) => {
      try {
        for (const entry of sources) {
          const key = await readKeyFile(entry.source);

          // nixie keeps what it has, and the check names the file.
          if (key !== null) {
            await context.write((tx) => writeTakenKey(tx, deps, entry, key));
          }
        }
      } finally {
        firstRound.resolve();
      }
    },
    waitForFirstRound: () => firstRound.promise,
    checkFiles: async () => {
      const keys = await Promise.all(sources.map((entry) => readKeyFile(entry.source)));

      const lost = sources.find((_entry, index) => keys[index] === null);

      return lost === undefined
        ? null
        : `The key file for ${lost.provider.name}${formatSetting(lost.source)} is missing or empty, so a new key there can't be taken.`;
    },
  };
}

interface DeploymentSource<Profile> {
  readonly provider: Provider<Profile>;
  readonly source: KeySource;
}

function collectSources<Profile>(
  providers: readonly Provider<Profile>[],
  first: FirstModel | null,
): readonly DeploymentSource<Profile>[] {
  return providers.flatMap((provider): DeploymentSource<Profile>[] => {
    if (provider.connect.kind === 'deployment') {
      return [{ provider, source: provider.connect }];
    }

    return first?.readKey !== undefined &&
      first.choice.provider === provider.id &&
      provider.connect.kind === 'paste'
      ? [{ provider, source: { ...first, readKey: first.readKey } }]
      : [];
  });
}

async function readKeyFile(source: KeySource): Promise<string | null> {
  try {
    const text = await source.readKey();

    const key = text.trim();

    return key === '' ? null : key;
  } catch {
    // The error can name a path, and the check already says which file it is.
    return null;
  }
}

async function writeTakenKey<Profile>(
  tx: WriteTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  entry: DeploymentSource<Profile>,
  key: string,
): Promise<void> {
  const provider = entry.provider;
  const credential = deps.credentials[provider.id];
  const digest = tx.fingerprint(key);

  const connection = await readConnection(tx, provider, deps.credentials);

  const isTaken = connection.row?.taken_digest === digest && !connection.isMoved;

  if (credential === undefined || isTaken) {
    return;
  }

  if (canTake(connection)) {
    await writeConnected(tx, {
      provider: provider.id,
      credential,
      ref: connection.ref,
      key,
      label: "set up with nixie's own settings",
      by: 'deployment',
      actionID: null,
      lastDay: entry.source.lastDay,
      origin: provider.reaches.origin,
    });
  }

  await writeProviderEvent(tx, {
    kind: PROVIDER_KINDS.keyTaken,
    clear: { provider: provider.id, digest },
  });
}

// A key that the user pasted stays, and so does their disconnecting.
function canTake(connection: Connection): boolean {
  const row = connection.row;

  return (
    row === null ||
    row.connected_by === null ||
    (row.connected_by === 'deployment' && row.is_connected === 1)
  );
}

function formatSetting(source: KeySource): string {
  return source.keySetting === undefined ? '' : ` (${source.keySetting})`;
}
