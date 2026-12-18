import type { KeyRing } from '@heynixie/events';
import { activateImport, stageImport, startHostPlan } from '@heynixie/kernel';
import type { AnyFeature, HostPlan } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { pickConversionResult } from './pick-conversion-result.ts';
import type { ImportTarget } from './types.ts';

export interface KernelTargetParts {
  readonly openKeyRing: ImportTarget['openKeyRing'];
  readonly openStore: ImportTarget['openStore'];

  // The distribution's host plan over the import's new store and key ring. Its actors declare the
  // owner and the assistant.
  readonly buildHostPlan: (store: Store, keyRing: KeyRing) => HostPlan<readonly AnyFeature[]>;
  readonly close: ImportTarget['close'];
}

// The import target on the kernel's installation: stages the import on the new store, runs the
// conversion window as a conversion-mode host, and activates in one commit.
export function createKernelTarget(parts: KernelTargetParts): ImportTarget {
  return {
    openKeyRing: parts.openKeyRing,
    openStore: parts.openStore,
    close: parts.close,
    stage: async (store, keyRing, actors) => {
      const plan = parts.buildHostPlan(store, keyRing);

      const staged = await stageImport(plan, actors);

      if (staged.kind === 'refused') {
        return { kind: 'refused', detail: `${staged.reason}: ${staged.detail}` };
      }

      const imported = new Set<string>(actors.map((actor) => actor.role));

      return {
        kind: 'staged',
        staged: {
          generatedActors: [...staged.actors]
            .filter(([role]) => !imported.has(role))
            .map(([role, actor]) => ({ role, id: actor.id, label: actor.label })),
          write: staged.write,
          read: staged.read,
          convert: async (work) => {
            // The host closes its store when it stops, and the import still verifies and activates
            // on that store afterwards.
            const started = await startHostPlan(
              { ...plan, store: { ...store, close: () => Promise.resolve() } },
              { mode: 'conversion' },
            );

            if (started.kind === 'refused') {
              return { kind: 'refused', detail: `${started.reason}: ${started.detail}` };
            }

            const host = started.host;

            try {
              const value = await work({
                act: async (role, operation, input) => {
                  const actor = host.actors.get(role);

                  invariant(actor !== undefined, `the host plan declares no ${role} actor`);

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
            const activated = await activateImport(
              { store, clock: plan.clock, actors: plan.actors },
              summary,
            );

            return activated.kind === 'activated'
              ? activated
              : { kind: 'refused', detail: `${activated.reason}: ${activated.detail}` };
          },
        },
      };
    },
  };
}
