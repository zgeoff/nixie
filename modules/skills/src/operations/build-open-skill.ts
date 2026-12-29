import { done, refuse } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { SkillsKit } from '../define-skills-kit.ts';
import { openInputSchema, openOutputSchema, openRefusalSchema } from '../schema/constants.ts';
import type { FileView, OpenOutput } from '../schema/constants.ts';
import type { SkillsScope } from '../state/create-skill-versions.ts';
import { toFileList } from '../state/to-file-list.ts';
import type { SkillsParts } from '../types.ts';
import { READ_IMPACT } from './constants.ts';
import { toListedView } from './to-listed-view.ts';

// The files of one version of a skill, and the skill's full history.
export function buildOpenSkill(kit: SkillsKit, parts: SkillsParts) {
  return kit.operation({
    description: 'Opens a skill at any version, with its files and its history.',
    input: openInputSchema,
    output: openOutputSchema,
    refusal: openRefusalSchema,
    describeRefusal: () => 'No skill has that ID or name, or it has no such version.',
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'Open a skill', fields: [] }),
    apply: async (tx, input) => {
      if ('name' in input) {
        const included = pickIncluded(parts, input.name);

        return included === null ? refuse({ kind: 'not-found' }) : done<OpenOutput>(included);
      }

      const found = parts.held
        .listWithChanges()
        .find((entry) => entry.skill.item.id === input.skillID);

      const number = input.version ?? found?.skill.number;

      if (found === undefined || number === undefined) {
        return refuse({ kind: 'not-found' });
      }

      const contents = await readFiles(tx, parts, found.skill.item.id, number);

      if (contents === null) {
        return refuse({ kind: 'not-found' });
      }

      return done<OpenOutput>({
        ...toListedView(found.skill),
        contents,
        history: found.changes.toReversed().map((entry) => ({
          changeID: entry.changeID,
          kind: entry.kind,
          version: entry.number,
          atMs: entry.atMs,
          actorID: entry.actorID,
        })),
      });
    },
  });
}

// A skill that a feature brings, which has the one version that came with this nixie.
function pickIncluded(parts: Pick<SkillsParts, 'held'>, name: string): OpenOutput | null {
  const skills = parts.held.listAll();
  const skill = skills.find((entry) => entry.item === null && entry.name === name);

  return skill?.item === null
    ? {
        ...toListedView(skill),
        contents: toFileViews(Object.fromEntries(skill.texts)),
        history: [],
      }
    : null;
}

function toFileViews(files: Readonly<Record<string, string>>): FileView[] {
  return toFileList(files)
    .map((file) => ({ path: file.path, text: file.text }))
    .toSorted(compareFiles);
}

// SKILL.md first, then the other files by path.
function compareFiles(left: FileView, right: FileView): number {
  if (left.path === 'SKILL.md' || right.path === 'SKILL.md') {
    return left.path === 'SKILL.md' ? -1 : 1;
  }

  return left.path < right.path ? -1 : 1;
}

// Null for a version that is forgotten, or that never was.
async function readFiles(
  tx: ReadTx<SkillsScope>,
  parts: SkillsParts,
  skillID: string,
  number: number,
): Promise<FileView[] | null> {
  const read = await parts.versions.read(tx, { type: 'skills.skill', id: skillID }, number);

  return read.kind === 'found' ? toFileViews(read.item.body.files) : null;
}
