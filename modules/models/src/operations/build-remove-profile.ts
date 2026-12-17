import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_MODELS } from '../constants.ts';
import { profileIDField } from '../inputs/profile-id-field.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type { ModelsScope, StoredRoles } from '../types.ts';

const removeProfileInput = z.strictObject({
  profileID: profileIDField,
  base: z.int().nonnegative().optional().describe('The settings version the change was made from.'),
});

const roleListOutput = z.array(z.enum(['conversation', 'task']));
const removeProfileOutput = z.object({ kind: z.literal('applied'), version: z.int() });

const removeProfileRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('in-use'), roles: roleListOutput }),
  z.object({ kind: z.literal('stale'), current: z.int() }),
]);

type RemoveProfileRefusal = z.infer<typeof removeProfileRefusal>;

// A role that names the profile keeps it, so a role never points at a profile that is gone.
export function buildRemoveProfile(): Operation<
  ModelsScope,
  z.infer<typeof removeProfileInput>,
  z.infer<typeof removeProfileOutput>,
  RemoveProfileRefusal
> {
  return {
    description: 'Removes a model profile that no role runs on.',
    input: removeProfileInput,
    output: removeProfileOutput,
    refusal: removeProfileRefusal,
    describeRefusal: describeRemoveProfileRefusal,
    impact: () => CHANGES_MODELS,
    describe: (input) => ({ sentence: `Remove the model profile ${input.profileID}`, fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      const current = await modelsSettings.read(tx);

      if (input.base !== undefined && input.base !== current.version) {
        return refuse({ kind: 'stale', current: current.version } as const);
      }

      if (!Object.hasOwn(current.values.profiles, input.profileID)) {
        return refuse({ kind: 'not-found' } as const);
      }

      const roles = collectRolesNaming(current.values.roles, input.profileID);

      if (roles.length > 0) {
        return refuse({ kind: 'in-use', roles } as const);
      }

      const profiles = Object.fromEntries(
        Object.entries(current.values.profiles).filter(
          ([profileID]) => profileID !== input.profileID,
        ),
      );

      const changed = await modelsSettings.change(tx, { profiles }, { base: current.version });

      return match(changed)
        .with({ kind: 'applied' }, (result) =>
          done({ kind: 'applied', version: result.version } as const),
        )
        .with({ kind: 'stale' }, (result) =>
          refuse({ kind: 'stale', current: result.current } as const),
        )
        .with({ kind: 'unchanged' }, { kind: 'invalid' }, () => {
          throw new Error('removing a stored profile always changes the profiles');
        })
        .exhaustive();
    },
  };
}

function describeRemoveProfileRefusal(refusal: RemoveProfileRefusal): string {
  return match(refusal)
    .with({ kind: 'not-found' }, () => 'No profile has that ID.')
    .with({ kind: 'in-use' }, (refused) =>
      refused.roles.length === 1
        ? `The ${refused.roles.join('')} role runs on this profile. Choose another profile for it first.`
        : 'The conversation and task roles run on this profile. Choose another profile for them first.',
    )
    .with(
      { kind: 'stale' },
      () => 'The model settings changed since you opened them. Reload them and try again.',
    )
    .exhaustive();
}

function collectRolesNaming(roles: StoredRoles, profileID: string): ('conversation' | 'task')[] {
  return (['conversation', 'task'] as const).filter((role) => roles[role] === profileID);
}
