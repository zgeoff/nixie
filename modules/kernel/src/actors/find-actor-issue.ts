import { isSystemActorID } from '../authoring/system-actor.ts';
import type { ResolvedInstallation } from '../installation/resolve-installation.ts';
import type { ActorDirectory } from './create-actor-directory.ts';

export function findActorIssue(
  installation: ResolvedInstallation,
  directory: ActorDirectory,
): string | null {
  for (const [role, actor] of installation.actors) {
    if (directory.isRetired(actor.id)) {
      return `the actor for the role ${role} is retired. Give its replacement a new role`;
    }

    if (directory.has(actor.id) || isSystemActorID(actor.id) || !actor.id) {
      return `the actor for the role ${role} conflicts with an existing identity. Restore the store from a backup`;
    }
  }

  return null;
}
