import type { DefinitionsInForce } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import type { SkillsConfig } from '@heynixie/skills';
import { readTaskSkills, renderListedSkillCatalog } from '@heynixie/skills';

export interface SkillCatalogQuery {
  // the names a job run or a started task's run may use
  readonly list: readonly string[];

  readonly contextWindow: number;
}

export interface SkillCatalogReader {
  readonly log: Log;
  readonly readInForce: () => DefinitionsInForce | null;
  readonly skills: Pick<SkillsConfig, 'catalogShare'>;
}

export async function readSkillCatalog(
  reader: SkillCatalogReader,
  query: SkillCatalogQuery,
): Promise<string | null> {
  const skills = await readTaskSkills(reader.log, {
    inForce: reader.readInForce(),
    list: query.list,
  });

  const capTokens = Math.floor(query.contextWindow * reader.skills.catalogShare);

  return renderListedSkillCatalog(query.list, skills, capTokens);
}
