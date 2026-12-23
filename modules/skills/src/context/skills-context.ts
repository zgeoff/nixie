import type { CatalogBlock, CatalogQuery, ListedSkill } from '../types.ts';
import { buildShownCatalog } from './build-shown-catalog.ts';
import { renderSkillCatalog } from './render-skill-catalog.ts';

export interface SkillsContextOptions {
  readonly conversationThreadID: string;

  // the assistant's skills, from the committed state
  readonly list: () => readonly ListedSkill[];
}

// The model loop's context reader for the skill catalog. It gives the conversation's model the
// catalog once, and again only when a compaction or a forget drops it, or when the skills change.
export function skillsContext(
  options: SkillsContextOptions,
): (query: CatalogQuery, signal: AbortSignal) => Promise<readonly CatalogBlock[]> {
  return (query) => {
    const blocks =
      query.threadID === options.conversationThreadID
        ? collectCatalogBlocks(options, query, query.contextWindow)
        : [];

    return Promise.resolve(blocks);
  };
}

const CATALOG_SHARE = 0.02;

function collectCatalogBlocks(
  options: SkillsContextOptions,
  query: CatalogQuery,
  contextWindow: number,
): readonly CatalogBlock[] {
  const skills = options.list();
  const catalog = renderSkillCatalog(skills, Math.floor(contextWindow * CATALOG_SHARE));

  if (catalog === null) {
    return [];
  }

  const shownItem = buildShownCatalog(skills);
  const isGiven = query.givenItems.includes(shownItem);

  return isGiven
    ? []
    : [
        {
          title: 'Skills',
          text: catalog,
          sources: skills.map((skill) => skill.item),
          shownItems: [shownItem],
        },
      ];
}
