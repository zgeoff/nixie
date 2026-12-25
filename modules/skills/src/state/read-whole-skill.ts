import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import type { AnySkill, Skill } from '../types.ts';
import type { SkillVersions, SkillsScope } from './create-skill-versions.ts';
import { toFileList } from './to-file-list.ts';

// The current version of a listed skill, with the text of every file.
export async function readWholeSkill(
  tx: ReadTx<SkillsScope>,
  versions: SkillVersions,
  listed: AnySkill,
): Promise<Skill> {
  if (listed.layer === 'included') {
    return { ...listed, files: listed.texts };
  }

  const read = await versions.read(tx, listed.item);

  invariant(read.kind === 'found', `the skill ${listed.name} would not read: ${read.kind}`);

  const checked = checkWrittenSkill(read.item.body.name, toFileList(read.item.body.files));

  invariant(checked.kind === 'checked', `the skill ${listed.name} no longer checks`);

  return checked.skill;
}
