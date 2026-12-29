import type { WiredRead } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { skillsContext } from './context/skills-context.ts';
import { defineSkillsKit } from './define-skills-kit.ts';
import { skillsGate } from './gate/skills-gate.ts';
import { makeAskerRead } from './lists/make-asker-read.ts';
import { pickAskedSkills } from './lists/pick-asked-skills.ts';
import { pickInForce } from './lists/pick-in-force.ts';
import { pickNamedSkills } from './lists/pick-named-skills.ts';
import { buildEditSkill } from './operations/build-edit-skill.ts';
import { buildListNotices } from './operations/build-list-notices.ts';
import { buildListSkills } from './operations/build-list-skills.ts';
import { buildOpenSkill } from './operations/build-open-skill.ts';
import { buildReadSkill } from './operations/build-read-skill.ts';
import { buildRetirement } from './operations/build-retirement.ts';
import { buildSwitchSkill } from './operations/build-switch-skill.ts';
import { buildWriteSkill } from './operations/build-write-skill.ts';
import { readOutputSchema } from './schema/constants.ts';
import type { ReadOutput } from './schema/constants.ts';
import { buildShownSkill } from './state/build-shown-skill.ts';
import { createHeldSkills } from './state/create-held-skills.ts';
import { createSkillVersions } from './state/create-skill-versions.ts';
import { readWholeSkill } from './state/read-whole-skill.ts';
import type {
  AskingTx,
  CatalogBlock,
  CatalogQuery,
  GateDecision,
  GateQuery,
  HostRead,
  NamedSkills,
  SkillFolderRead,
  SkillsOptions,
} from './types.ts';

// The skills of every layer: the user's, and the assistant's own, which stand in for the user's of the
// same name, and the ones that features bring. A name means the skill in force, for everyone. Policy decides whether a change of the
// assistant's waits for the user. The gate and the catalog read the committed state.
export function skills(options: SkillsOptions) {
  const versions = createSkillVersions();
  const held = createHeldSkills(options.isOwner, options.included);
  const kit = defineSkillsKit(versions);
  const readAsker = makeAskerRead(options);
  const parts = { versions, held, isOwner: options.isOwner, readAsker };

  const operations = {
    'skills.read': buildReadSkill(kit, parts),
    'skills.list': buildListSkills(kit, parts),
    'skills.open': buildOpenSkill(kit, parts),
    'skills.write': buildWriteSkill(kit, parts),
    'skills.edit': buildEditSkill(kit, parts),
    'skills.retire': buildRetirement(kit, parts, {
      retired: true,
      toolName: 'skills_retire',
      description:
        "Retires a skill you wrote. Use it to take a procedure you no longer follow off your skill list without losing its files. To bring it back, use skills_restore. You can't retire a skill that {{ owner.name }} wrote, your own version of such a skill, or one whose words {{ owner.name }} changed.",
    }),
    'skills.restore': buildRetirement(kit, parts, {
      retired: false,
      toolName: 'skills_restore',
      description:
        'Restores a skill you retired, with its files, to your skill list. Use it when you follow its procedure again. It refuses while another skill on your list has the name, and for a skill that {{ owner.name }} retired.',
    }),
    'skills.switch': buildSwitchSkill(kit, parts),
    'skills.notices': buildListNotices(kit, parts),
  } as const;

  const feature = kit.feature({
    about: 'find, read, write, edit, retire and switch skills on or off.',
    operations,
    projections: [versions.projection],
    inMemory: [held.projection],
  });

  const listInForce = () => pickInForce(held.listAll());
  const pickCatalog = skillsContext({ list: listInForce });

  const pickDecision = skillsGate({
    list: held.listAll,
    renderOutsideText: options.renderOutsideText,
  });

  // The shown items a tool result gives the model: one for the instructions of a skill, so the gate knows
  // the model holds them, and none for a file or a miss.
  const listShownItems = (
    operation: string,
    value: unknown,
    returned = value,
  ): readonly string[] => {
    if (operation !== 'skills.read') {
      return [];
    }

    const parsed = readOutputSchema.safeParse(value);

    if (parsed.data?.kind !== 'skill') {
      return [];
    }

    const read = parsed.data;

    if (returned !== value && returned !== read.text && !hasRead(returned, read)) {
      return [];
    }

    return listInForce()
      .filter((skill) => skill.name === read.skill && skill.version === read.version)
      .map((skill) => buildShownSkill(skill));
  };

  return {
    feature,
    listShownItems,

    // The list of skills that a thread's model gets.
    catalog: async (
      wired: WiredRead,
      query: CatalogQuery,
      signal: AbortSignal,
    ): Promise<readonly CatalogBlock[]> => {
      const listed = await options.readListed(wired, query.threadID);

      return pickCatalog({ ...query, listed }, signal);
    },

    // The gate that the model loop asks before a call runs. The loop asks with plain values, so the
    // gate reads the thread's skills itself.
    makeGate:
      (read: HostRead) =>
      async (query: GateQuery, signal: AbortSignal): Promise<GateDecision> => {
        const listed = await read((wired) => options.readListed(wired, query.threadID));

        return pickDecision({ ...query, listed }, signal);
      },

    // Checks the names that an action gives something else, such as a new task.
    pickNamed: kit.readPort(
      async (tx, action: AskingTx['action'], names: readonly string[]): Promise<NamedSkills> => {
        const asker = await readAsker({ wired: tx.wired, action });

        return pickNamedSkills(held.listAll(), asker, names);
      },
    ),

    // Every file of one skill for the action that asks, or null for a name that its thread doesn't have.
    readFolder: kit.readPort(
      async (tx, action: AskingTx['action'], name: string): Promise<SkillFolderRead | null> => {
        const asker = await readAsker({ wired: tx.wired, action });

        const listed = pickAskedSkills(held.listAll(), asker).find((skill) => skill.name === name);

        if (listed === undefined) {
          return null;
        }

        const whole = await readWholeSkill(tx, versions, listed);

        return { files: whole.files };
      },
    ),
  };
}

function hasRead(value: unknown, read: Extract<ReadOutput, { kind: 'skill' }>): boolean {
  if (Array.isArray(value)) {
    return value.some((item: unknown) => hasRead(item, read));
  }

  if (!isRecord(value)) {
    return false;
  }

  if (
    value['kind'] === 'skill' &&
    value['skill'] === read.skill &&
    value['version'] === read.version &&
    value['text'] === read.text
  ) {
    return true;
  }

  return Object.values(value).some((item) => hasRead(item, read));
}
