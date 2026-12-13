import type { DefinitionsInForce } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import type { Harness } from '@heynixie/models';
import type { SkillsConfig } from '@heynixie/skills';
import { loadOrPinTaskSkills, renderSkillCatalog } from '@heynixie/skills';

export interface SkillCatalogLoaderOptions {
  readonly log: Log;

  readonly readInForce: () => DefinitionsInForce | null;

  readonly harness: Pick<Harness, 'contextWindow'>;
  readonly skills: Pick<SkillsConfig, 'catalogShare'>;
}

export function makeSkillCatalogLoader(
  options: SkillCatalogLoaderOptions,
): (taskID: string) => Promise<string | null> {
  const capTokens = Math.floor(options.harness.contextWindow * options.skills.catalogShare);

  return async (taskID) => {
    const inForce = options.readInForce();

    const skills = await loadOrPinTaskSkills(options.log, {
      thread: taskID,
      inForce,
      list: inForce?.conversationSkills ?? [],
    });

    return renderSkillCatalog(skills, capTokens).text;
  };
}
