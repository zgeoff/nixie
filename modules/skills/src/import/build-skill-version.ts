import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import type { SkillBody } from '../schema/skill-body-schema.ts';
import { toFileList } from '../state/to-file-list.ts';

export type SkillVersion =
  | {
      readonly kind: 'checked';
      readonly body: SkillBody;

      // the content hash the model reads as the skill's version
      readonly version: string;
    }
  | { readonly kind: 'refused'; readonly problems: readonly string[] };

// The body of one imported version of a skill, checked as skills_write checks one, with the content
// hash that the same files get anywhere.
export function buildSkillVersion(
  name: string,
  files: Readonly<Record<string, string>>,
): SkillVersion {
  const checked = checkWrittenSkill(name, toFileList(files));

  return checked.kind === 'refused'
    ? checked
    : {
        kind: 'checked',
        body: { name, files: Object.fromEntries(checked.skill.files) },
        version: checked.skill.version,
      };
}
