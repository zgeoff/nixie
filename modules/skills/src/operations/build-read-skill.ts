import { normalize } from 'node:path/posix';
import { done, invalid } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import type { SkillsKit } from '../define-skills-kit.ts';
import { pickAskedSkills } from '../lists/pick-asked-skills.ts';
import { readInputSchema, readOutputSchema } from '../schema/constants.ts';
import type { ReadInput, ReadOutput } from '../schema/constants.ts';
import type { SkillVersions, SkillsScope } from '../state/create-skill-versions.ts';
import { readWholeSkill } from '../state/read-whole-skill.ts';
import type { ListedSkill, SkillsParts } from '../types.ts';
import { READ_IMPACT } from './constants.ts';

export function buildReadSkill(kit: SkillsKit, parts: SkillsParts) {
  return kit.operation({
    toolName: 'skills_read',
    description:
      "Reads a skill on your list, and returns its version with its instructions and the names of its other files, or one of those files. Use it before you start work that matches a skill's description, and follow what it says. A skill grants nothing, so each action it describes is an ordinary tool call.",
    input: readInputSchema,
    output: readOutputSchema,
    check: (input) =>
      input.path === undefined || isInsideFolder(normalize(input.path))
        ? undefined
        : invalid('path', "write a path inside the skill's folder, such as references/fields.md"),
    impact: () => READ_IMPACT,
    describe: (input) => ({
      sentence: `Read the skill ${input.name}`,
      fields: input.path === undefined ? [] : [{ label: 'File', value: normalize(input.path) }],
    }),
    apply: async (tx, input) => {
      const asker = await parts.readAsker(tx);

      const listed = pickAskedSkills(parts.held.list(), asker);

      const output = await readSkill(tx, parts.versions, listed, input);

      return done(output);
    },

    // A forget of a skill erases every result whose text came from it, so the instructions and
    // each file name the skill; a miss names nothing.
    sources: (output, reads) =>
      output.kind === 'skill' || output.kind === 'file'
        ? reads.filter((read) => read.type === SKILL_SUBJECT_TYPE)
        : [],
  });
}

function isInsideFolder(path: string): boolean {
  const parts = path.split('/');

  return (
    !path.includes('\\') && parts.every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

async function readSkill(
  tx: ReadTx<SkillsScope>,
  versions: SkillVersions,
  listed: readonly ListedSkill[],
  input: ReadInput,
): Promise<ReadOutput> {
  const found = listed.find((skill) => skill.name === input.name);

  if (found === undefined) {
    return { kind: 'not-listed', skill: input.name };
  }

  const skill = await readWholeSkill(tx, versions, found);

  if (input.path === undefined) {
    return {
      kind: 'skill',
      skill: skill.name,
      version: skill.version,
      text: skill.body,
      files: [...found.files],
    };
  }

  const path = normalize(input.path);
  const text = skill.files.get(path);

  return text === undefined
    ? { kind: 'no-file', skill: skill.name, path }
    : { kind: 'file', skill: skill.name, version: skill.version, path, text };
}
