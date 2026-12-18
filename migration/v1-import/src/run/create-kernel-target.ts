import type { KeyRing } from '@heynixie/events';
import { activateImport, stageImport, startHost } from '@heynixie/kernel';
import type {
  AnyFeature,
  HostSetUp,
  ImportedActor,
  InstallationRefused,
  OpenedInstallation,
} from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { pickConversionResult } from './pick-conversion-result.ts';
import type { ImportTarget } from './types.ts';

export interface OpenedTarget {
  readonly kind: 'opened';
  readonly installation: OpenedInstallation<string>;
  readonly setUp: HostSetUp<readonly AnyFeature[]>;
}

export interface KernelTargetParts {
  readonly openKeyRing: ImportTarget['openKeyRing'];
  readonly openStore: ImportTarget['openStore'];

  // Opens an installation that only an import may write to, on the import's new store, and says what
  // the distribution starts on it. Its roles declare the owner and the assistant.
  readonly open: (
    store: Store,
    keyRing: KeyRing,
    importedActors: readonly ImportedActor[],
  ) => Promise<OpenedTarget | InstallationRefused>;
  readonly close: ImportTarget['close'];
}

// The import target on the kernel's installation: stages the import on the new store, runs the
// conversion window on a host that sends nothing, and activates in one commit.
export function createKernelTarget(parts: KernelTargetParts): ImportTarget {
  return {
    openKeyRing: parts.openKeyRing,
    openStore: parts.openStore,
    close: parts.close,
    stage: async (store, keyRing, actors) => {
      // The host closes its store when it stops, and the import still verifies and activates on that
      // store afterwards.
      const opened = await parts.open(
        { ...store, close: () => Promise.resolve() },
        keyRing,
        actors,
      );

      if (opened.kind === 'refused') {
        return { kind: 'refused', detail: `${opened.reason}: ${opened.detail}` };
      }

      const installation = opened.installation;

      const staged = await stageImport(installation, opened.setUp);

      if (staged.kind === 'refused') {
        return { kind: 'refused', detail: `${staged.reason}: ${staged.detail}` };
      }

      const imported = new Set<string>(actors.map((actor) => actor.role));

      return {
        kind: 'staged',
        staged: {
          generatedActors: Object.entries(installation.actors)
            .filter(([role]) => !imported.has(role))
            .map(([role, actor]) => ({ role, id: actor.id, label: actor.label })),
          write: staged.write,
          read: staged.read,
          convert: async (work) => {
            const started = await startHost(installation, opened.setUp);

            if (started.kind === 'refused') {
              return { kind: 'refused', detail: `${started.reason}: ${started.detail}` };
            }

            const host = started.host;

            try {
              const value = await work({
                act: async (role, operation, input) => {
                  const actor = installation.actors[role];

                  invariant(actor !== undefined, `the distribution declares no ${role} actor`);

                  const result = await host
                    .capability(actor, [operation])
                    .actUnchecked(operation, input);

                  return pickConversionResult(result);
                },
              });

              return { kind: 'converted', value };
            } finally {
              await host.stop();
            }
          },
          activate: async (summary) => {
            const activated = await activateImport(installation, summary);

            return activated.kind === 'activated'
              ? activated
              : { kind: 'refused', detail: `${activated.reason}: ${activated.detail}` };
          },
        },
      };
    },
  };
}
