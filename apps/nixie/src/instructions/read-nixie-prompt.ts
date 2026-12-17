import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { DEFAULT_OWNER_NAME, readDefinitions, renderPrompt } from '@heynixie/instructions';
import type { WiredPlaces } from '@heynixie/instructions';
import { readSkills } from '@heynixie/skills';
import type { ParsedSkills, Skill } from '@heynixie/skills';
import type { RenderTaskSystem } from '@heynixie/tasks';
import { readOptionalText } from '@zgeoff/std';

export type NixiePrompt =
  | {
      readonly kind: 'read';
      readonly system: string;

      // Each task's own system prompt, from its name and brief.
      readonly renderTaskSystem: RenderTaskSystem;
      readonly skills: readonly Skill[];

      // Each file nixie read past and why, such as a setting this release doesn't apply.
      readonly warnings: readonly string[];
    }
  | { readonly kind: 'refused'; readonly detail: string };

// What the standard distribution offers the model, so the prompt names only places it can reach.
const NIXIE_PLACES: WiredPlaces = {
  memory: true,
  reminders: true,
  skills: true,
  notebook: true,
  tasks: true,
};

// Renders the conversation's system prompt and reads its skills from the owner's definitions folder,
// once at start, as v1 read them. A folder nixie can't apply refuses with each file and why.
export async function readNixiePrompt(
  definitionsDir: string | undefined,
  ownerName: string | undefined,
  toolNames: readonly string[],
): Promise<NixiePrompt> {
  const read = await readDefinitions((path) =>
    definitionsDir === undefined
      ? Promise.resolve(undefined)
      : readOptionalText(join(definitionsDir, path)),
  );

  const skillsRead =
    definitionsDir === undefined
      ? ({ kind: 'parsed', skills: [], warnings: [] } as const)
      : await readSkillsFolder(definitionsDir, toolNames);

  const problems = [
    ...(read.kind === 'refused' ? read.problems : []),
    ...(skillsRead.kind === 'refused' ? skillsRead.problems : []),
  ];

  if (read.kind === 'refused' || skillsRead.kind === 'refused') {
    const detail = problems.map((problem) => `${problem.path}: ${problem.reason}`).join('; ');

    return { kind: 'refused', detail };
  }

  const persona = read.definitions.persona;
  const owner = { name: ownerName ?? DEFAULT_OWNER_NAME };

  const system = renderPrompt(
    'session',
    { persona, owner, places: NIXIE_PLACES },
    read.definitions.prompts,
  );

  const renderTaskSystem: RenderTaskSystem = (task) =>
    renderPrompt('task', { persona, owner, task }, read.definitions.prompts);

  const warnings = [...read.definitions.warnings, ...skillsRead.warnings].map(
    (warning) => `${warning.path}: ${warning.reason}`,
  );

  return { kind: 'read', system, renderTaskSystem, skills: skillsRead.skills, warnings };
}

// A folder or file that isn't there means no skills, as in v1. Any other read error, such as a
// permission error, refuses the folder, so the owner's skills never vanish without a word.
async function readSkillsFolder(
  definitionsDir: string,
  toolNames: readonly string[],
): Promise<ParsedSkills> {
  try {
    return await readSkills(buildSkillsFolder(definitionsDir), { tools: toolNames });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    return { kind: 'refused', problems: [{ path: 'skills', reason }] };
  }
}

function buildSkillsFolder(definitionsDir: string) {
  return {
    listSkillFiles: async () => {
      try {
        const entries = await readdir(join(definitionsDir, 'skills'), {
          recursive: true,
          withFileTypes: true,
        });

        return entries
          .filter((entry) => entry.isFile())
          .map((entry) => relative(definitionsDir, join(entry.parentPath, entry.name)));
      } catch (error) {
        if (isMissing(error)) {
          return [];
        }

        throw error;
      }
    },
    read: async (path: string) => {
      const bytes = await readFile(join(definitionsDir, path)).catch((error: unknown) => {
        if (isMissing(error)) {
          return null;
        }

        throw error;
      });

      return bytes === null ? undefined : new Uint8Array(bytes);
    },
  };
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
