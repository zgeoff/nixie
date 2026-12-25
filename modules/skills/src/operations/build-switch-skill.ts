import { done, refuse } from '@heynixie/kernel';
import type { SkillsKit } from '../define-skills-kit.ts';
import { switchInputSchema, switchOutputSchema, switchRefusalSchema } from '../schema/constants.ts';
import type { SkillsParts } from '../types.ts';
import { writeSwitched } from './write-switched.ts';

// Your switch for a name, which covers every skill that has it, retired ones too.
export function buildSwitchSkill(kit: SkillsKit, parts: SkillsParts) {
  const listNamed = (name: string) => parts.held.listAll().filter((skill) => skill.name === name);

  return kit.operation({
    description:
      'Switches a skill on or off for the conversation, and for each task with no skill list of its own.',
    input: switchInputSchema,
    output: switchOutputSchema,
    refusal: switchRefusalSchema,
    describeRefusal: () => 'No skill has that name.',
    check: (input) =>
      listNamed(input.name).length === 0 ? refuse({ kind: 'not-found' }) : undefined,
    impact: (input) => ({
      changesData: true,
      undoable: true,
      destinations: [],
      widensAccess: false,
      uses: listNamed(input.name).flatMap((skill) => skill.item ?? []),
    }),
    describe: (input) => ({
      sentence: `Switch the skill ${input.name} ${input.isOn ? 'on' : 'off'}`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const named = listNamed(input.name);

      if (named.length === 0) {
        return refuse({ kind: 'not-found' });
      }

      if (named.some((skill) => skill.isOn !== input.isOn)) {
        await writeSwitched(tx, {
          isOn: input.isOn,
          skillIDs: named.flatMap((skill) => skill.item?.id ?? []),
          included: named.find((skill) => skill.layer === 'included')?.name ?? null,
        });
      }

      return done({ isOn: input.isOn });
    },
    sources: () => [],
  });
}
