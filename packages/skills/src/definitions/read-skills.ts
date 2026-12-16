import type { ParsedSkills, ReadSkillsOptions, SkillsFolder } from '../types.ts';
import { MANIFEST_PATH } from './constants.ts';
import { parseSkills } from './parse-skills.ts';

// The skills of the owner's definitions folder, as v1 kept them: a folder under skills/ for each
// skill, checked against skills/skills.lock.json when the lock lists it, and the conversation's
// skills named by skills in nixie.yaml, or every skill when it names none.
export async function readSkills(
  folder: SkillsFolder,
  options: ReadSkillsOptions,
): Promise<ParsedSkills> {
  const paths = await folder.listSkillFiles();

  const [manifest, ...contents] = await Promise.all([
    folder.read(MANIFEST_PATH),
    ...paths.map((path) => folder.read(path)),
  ]);

  const files = new Map(
    paths.flatMap((path, index): (readonly [string, Uint8Array])[] => {
      const bytes = contents[index];

      return bytes === undefined ? [] : [[path, bytes]];
    }),
  );

  const manifestText = manifest === undefined ? undefined : new TextDecoder().decode(manifest);

  return parseSkills(files, manifestText, options.tools);
}
