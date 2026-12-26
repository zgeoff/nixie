import type { FileStorage } from '@heynixie/files';
import { createInstallation } from '@heynixie/kernel';
import type { Actor, Clock, Feature, HostPlan, IDSource, Import } from '@heynixie/kernel';
import type { ImportInto } from '@heynixie/kernel/import';
import { pickConversionResult } from './pick-conversion-result.ts';
import { describeError } from './refuse.ts';
import type {
  GeneratedActor,
  ImportSummary,
  ImportTarget,
  ImportedActor,
  StagedTarget,
} from './types.ts';

export interface KernelTargetParts<Role extends string> {
  readonly openKeyRing: ImportTarget['openKeyRing'];
  readonly openStore: ImportTarget['openStore'];
  readonly clock: Clock;
  readonly ids: IDSource;

  // Each role the distribution acts as, with its label. They include the owner and the assistant.
  readonly roles: Readonly<Record<Role | ImportedActor['role'], string>>;

  readonly openFiles: ImportTarget['openFiles'];

  // The distribution for the installation's actors, over the storage of its files.
  readonly build: (
    actors: Readonly<Record<Role, Actor>>,
    files: FileStorage,
  ) => {
    readonly plan: HostPlan<readonly Feature[]>;

    // What fills a new installation of it, such as its starter rules.
    readonly imports: readonly Import<Role | ImportedActor['role']>[];
  };
  readonly close: ImportTarget['close'];
}

interface HeldCreation {
  // the actors that v1 did not bring
  generated: readonly GeneratedActor[];
  summary: ImportSummary | null;

  // why the distribution could not fill the installation
  failure: string | null;
}

// The import target on the kernel's installation: creates it with v1's actors, writes v1's history,
// what the distribution fills a new installation with, and v1's definitions, in that order, and
// switches it on in one commit with the summary.
export function createKernelTarget<const Role extends string>(
  parts: KernelTargetParts<Role>,
): ImportTarget {
  return {
    openKeyRing: parts.openKeyRing,
    openStore: parts.openStore,
    openFiles: parts.openFiles,
    close: parts.close,
    create: async (creation) => {
      const imported = new Set<string>(creation.actors.map((actor) => actor.role));

      const held: HeldCreation = { generated: [], summary: null, failure: null };

      const runHistory: Import<Role | ImportedActor['role']> = (into) =>
        creation.writeHistory(toStagedTarget(into, held.generated));

      const runDefinitions: Import<Role | ImportedActor['role']> = async (into) => {
        held.summary = await creation.writeDefinitions(toStagedTarget(into, held.generated));
      };

      const makeNoted =
        (run: Import<Role | ImportedActor['role']>): Import<Role | ImportedActor['role']> =>
        async (into) => {
          try {
            await run(into);
          } catch (error) {
            held.failure = describeError(error);
            throw error;
          }
        };

      try {
        const created = await createInstallation(creation.store, {
          keyRing: creation.keyRing,
          clock: parts.clock,
          ids: parts.ids,
          roles: parts.roles,
          importedActors: creation.actors,
          build: (all) => {
            held.generated = Object.entries(all)
              .filter(([role]) => !imported.has(role))
              .map(([role, actor]) => ({ role, id: actor.id, label: actor.label }));

            const built = parts.build(all, creation.files);

            return {
              plan: built.plan,
              imports: [runHistory, ...built.imports.map((run) => makeNoted(run)), runDefinitions],
            };
          },
          summary: () => held.summary,
        });

        return created.kind === 'created'
          ? { kind: 'created', installationID: created.id }
          : { kind: 'refused', detail: `${created.reason}: ${created.detail}` };
      } catch (error) {
        if (held.failure === null) {
          throw error;
        }

        return {
          kind: 'refused',
          detail: `your distribution could not fill the new installation: ${held.failure}`,
        };
      }
    },
  };
}

function toStagedTarget(
  into: ImportInto<ImportedActor['role']>,
  generatedActors: readonly GeneratedActor[],
): StagedTarget {
  return {
    generatedActors,
    write: (work) => into.write(work),

    // A read runs in a write transaction too, so it sees every write before it.
    read: (work) => into.write(work),
    convert: async (work) => {
      const value = await work({
        act: async (role, operation, input) => {
          const result = await into.act(role, operation, input);

          return pickConversionResult(result);
        },
      });

      return { kind: 'converted', value };
    },
  };
}
