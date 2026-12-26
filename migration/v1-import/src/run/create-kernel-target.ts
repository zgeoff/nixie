import type { FileStorage } from '@heynixie/files';
import { createInstallation } from '@heynixie/kernel';
import type { Actor, Clock, Feature, HostPlan, IDSource } from '@heynixie/kernel';
import type { ImportInto } from '@heynixie/kernel/import';
import { pickConversionResult } from './pick-conversion-result.ts';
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

  // The distribution's plan for the installation's actors, over the storage of its files.
  readonly build: (
    actors: Readonly<Record<Role, Actor>>,
    files: FileStorage,
  ) => HostPlan<readonly Feature[]>;
  readonly close: ImportTarget['close'];
}

// The import target on the kernel's installation: creates it with v1's actors, runs the import as
// its one import, and switches it on in one commit with the summary the import returns.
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

      const held: { summary: ImportSummary | null } = { summary: null };

      const makeImport =
        (generated: readonly GeneratedActor[]) =>
        async (into: ImportInto<ImportedActor['role']>) => {
          held.summary = await creation.run(toStagedTarget(into, generated));
        };

      const created = await createInstallation(creation.store, {
        keyRing: creation.keyRing,
        clock: parts.clock,
        ids: parts.ids,
        roles: parts.roles,
        importedActors: creation.actors,
        build: (all) => {
          const generated = Object.entries(all)
            .filter(([role]) => !imported.has(role))
            .map(([role, actor]) => ({ role, id: actor.id, label: actor.label }));

          return {
            plan: parts.build(all, creation.files),
            imports: [makeImport(generated)],
          };
        },
        summary: () => held.summary,
      });

      return created.kind === 'created'
        ? { kind: 'created', installationID: created.id }
        : { kind: 'refused', detail: `${created.reason}: ${created.detail}` };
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
