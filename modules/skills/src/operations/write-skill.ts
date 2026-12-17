import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import type { WriteOutput } from '../schema/constants.ts';
import type { SkillVersions, SkillsScope } from '../state/create-skill-versions.ts';
import { pickSkillView } from '../state/pick-skill-view.ts';
import type { ListedSkill, SkillLayer } from '../types.ts';

export interface SkillWriteDeps {
  readonly versions: SkillVersions;
  readonly skills: readonly ListedSkill[];
  readonly layer: SkillLayer;
}

export interface SkillWrite {
  readonly name: string;

  // the version the write was asked against, or null for a new skill
  readonly base: string | null;
  readonly files: Readonly<Record<string, string>>;
}

// Writes a skill's whole set of files as a new version of the writer's layer. A call held for the
// owner runs later, so a skill that changed in between makes the write stale, as v1 lapsed it.
export async function writeSkill(
  tx: WriteTx<SkillsScope>,
  deps: SkillWriteDeps,
  write: SkillWrite,
): Promise<WriteOutput> {
  const name = write.name;
  const checked = checkWrittenSkill(name, write.files);

  if (checked.kind === 'refused') {
    return checked;
  }

  const current = pickSkillView(deps.skills, deps.layer).find((skill) => skill.name === name);

  if ((current?.version ?? null) !== write.base) {
    return { kind: 'stale', name, version: current?.version ?? null };
  }

  const version = checked.skill.version;

  if (current?.version === version) {
    return { kind: 'unchanged', name, version };
  }

  const body = { name, files: { ...write.files } };
  const target = deps.skills.find((skill) => skill.layer === deps.layer && skill.name === name);

  if (target === undefined) {
    const written = await deps.versions.write(tx, body);

    invariant(written.kind === 'applied', `a new skill was not written: ${written.kind}`);

    return { kind: 'applied', name, version };
  }

  const base = await writeRestoredBase(tx, deps.versions, target);
  const edited = await deps.versions.edit(tx, target.item, { base, body });

  invariant(
    edited.kind === 'applied' || edited.kind === 'unchanged',
    `the skill ${name} was not edited: ${edited.kind}`,
  );

  return { kind: 'applied', name, version };
}

// A retired skill of the writer's layer comes back when the writer writes its name again.
async function writeRestoredBase(
  tx: WriteTx<SkillsScope>,
  versions: SkillVersions,
  target: ListedSkill,
): Promise<number> {
  if (target.state === 'active') {
    return target.number;
  }

  const restored = await versions.restore(tx, target.item, target.number);

  invariant(restored.kind === 'applied', `the skill ${target.name} was not restored`);

  return restored.item.version;
}
