import type { ReadTx } from '@heynixie/kernel';
import type { SkillsScope } from '../state/create-skill-versions.ts';
import type { SkillsParts } from '../types.ts';

// Opens each skill of the name, so a forget of one erases a refusal that names it.
export async function readNamed(
  tx: ReadTx<SkillsScope>,
  parts: Pick<SkillsParts, 'held' | 'versions'>,
  name: string,
): Promise<void> {
  for (const skill of parts.held.list().filter((entry) => entry.name === name)) {
    await parts.versions.read(tx, skill.item);
  }
}
