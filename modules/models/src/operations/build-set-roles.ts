import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_MODELS } from '../constants.ts';
import { profileIDField } from '../inputs/profile-id-field.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import { readModelsState } from '../state/read-models-state.ts';
import type { ModelsOptions, ModelsScope, RouteProfile } from '../types.ts';

const roleField = profileIDField
  .nullable()
  .optional()
  .describe("The profile ID, null for the role's fallback, or left out to keep it.");

const setRolesInput = z.strictObject({
  conversation: roleField,
  task: roleField,
  base: z.int().nonnegative().optional().describe('The settings version the change was made from.'),
});

const setRolesOutput = z.object({ kind: z.enum(['applied', 'unchanged']), version: z.int() });

const setRolesRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-defined'), profileID: z.string() }),
  z.object({ kind: z.literal('invalid'), issue: z.string() }),
  z.object({ kind: z.literal('stale'), current: z.int() }),
]);

type SetRolesRefusal = z.infer<typeof setRolesRefusal>;

// Chooses the profile each role runs on. A role takes only a profile that runs now.
export function buildSetRoles<Profile extends RouteProfile, Prices>(
  options: ModelsOptions<Profile, Prices>,
): Operation<
  ModelsScope,
  z.infer<typeof setRolesInput>,
  z.infer<typeof setRolesOutput>,
  SetRolesRefusal
> {
  return {
    description: 'Chooses the model profile the conversation and tasks run on.',
    input: setRolesInput,
    output: setRolesOutput,
    refusal: setRolesRefusal,
    describeRefusal: describeSetRolesRefusal,
    impact: () => CHANGES_MODELS,
    describe: (input) => ({
      sentence: 'Choose the model profiles',
      fields: [
        ...(input.conversation === undefined
          ? []
          : [{ label: 'Conversation', value: input.conversation ?? 'the default' }]),
        ...(input.task === undefined
          ? []
          : [{ label: 'Tasks', value: input.task ?? 'the default' }]),
      ],
    }),
    sources: () => [],
    apply: async (tx, input) => {
      const state = await readModelsState(tx, options);

      if (input.base !== undefined && input.base !== state.version) {
        return refuse({ kind: 'stale', current: state.version } as const);
      }

      for (const profileID of [input.conversation, input.task]) {
        if (profileID === undefined || profileID === null) {
          continue;
        }

        const read = state.profiles.get(profileID);

        if (read === undefined) {
          return refuse({ kind: 'not-defined', profileID } as const);
        }

        if (read.kind === 'invalid') {
          return refuse({ kind: 'invalid', issue: read.issue } as const);
        }
      }

      const current = state.values.roles;

      const conversation =
        input.conversation === undefined ? current.conversation : input.conversation;

      const task = input.task === undefined ? current.task : input.task;
      const isSame = conversation === current.conversation && task === current.task;
      const roles = { conversation, task, changedAtMs: isSame ? current.changedAtMs : tx.nowMs };

      const changed = await modelsSettings.change(tx, { roles }, { base: state.version });

      return match(changed)
        .with({ kind: 'applied' }, { kind: 'unchanged' }, (result) =>
          done({ kind: result.kind, version: result.version }),
        )
        .with({ kind: 'stale' }, (result) =>
          refuse({ kind: 'stale', current: result.current } as const),
        )
        .with({ kind: 'invalid' }, (result) =>
          refuse({
            kind: 'invalid',
            issue: result.issues.map((issue) => issue.message).join('; '),
          } as const),
        )
        .exhaustive();
    },
  };
}

function describeSetRolesRefusal(refusal: SetRolesRefusal): string {
  return match(refusal)
    .with({ kind: 'not-defined' }, (refused) => `No profile has the ID ${refused.profileID}.`)
    .with({ kind: 'invalid' }, (refused) => `That profile can't run: ${refused.issue}.`)
    .with(
      { kind: 'stale' },
      () => 'The model settings changed since you opened them. Reload them and try again.',
    )
    .exhaustive();
}
