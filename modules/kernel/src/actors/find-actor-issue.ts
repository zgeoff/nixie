import { isSystemActorID } from '../authoring/system-actor.ts';
import type { ResolvedInstallation } from '../installation/resolve-installation.ts';
import type { ImportedActor } from '../types.ts';
import type { ActorDirectory } from './create-actor-directory.ts';

export function findActorIssue(
  installation: ResolvedInstallation,
  directory: ActorDirectory,
  imports: readonly ImportedActor[],
): string | null {
  for (const [role, actor] of installation.actors) {
    if (directory.isRetired(actor.id)) {
      return `the actor for the role ${role} is retired. Give its replacement a new role`;
    }

    if (directory.has(actor.id) || isSystemActorID(actor.id) || !actor.id) {
      return `the actor for the role ${role} conflicts with an existing identity. Restore the store from a backup`;
    }
  }

  const seen = new Set<string>();

  for (const entry of imports) {
    const id = entry.actor.id;
    const role = entry.role;
    const binding = installation.recorded.get(id);

    if (
      !id ||
      isSystemActorID(id) ||
      seen.has(id) ||
      (directory.has(id) && !directory.isImported(id)) ||
      binding !== role ||
      (role !== undefined && (installation.actors.has(role) || !installation.stored.has(id)))
    ) {
      return `the old actor ${id} conflicts with its binding${role === undefined ? '' : ` for ${role}`}. Restore the store from a backup`;
    }

    seen.add(id);
  }

  return null;
}
