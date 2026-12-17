import type { CatalogBlock, CatalogQuery, ListedSkill } from '../types.ts';
import { buildCatalogMark } from './build-catalog-mark.ts';
import { renderSkillCatalog } from './render-skill-catalog.ts';

export interface SkillsContextOptions {
  readonly conversationThreadID: string;

  // the assistant's skills, from the committed state
  readonly list: () => readonly ListedSkill[];

  // the context window in tokens of the model the next request goes to; the catalog gets 2% of it,
  // as in v1
  readonly readContextWindow: () => number;
}

// The model loop's context reader for the skill catalog. It gives the conversation's model the
// catalog once, and again only when a compaction or a forget drops it, or when the skills change.
export function skillsContext(
  options: SkillsContextOptions,
): (query: CatalogQuery, signal: AbortSignal) => Promise<readonly CatalogBlock[]> {
  return (query) => {
    const blocks =
      query.threadID === options.conversationThreadID
        ? collectCatalogBlocks(options, query, options.readContextWindow())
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

  const mark = buildCatalogMark(skills);
  const isGiven = query.givenMarks.includes(mark);

  return isGiven
    ? []
    : [
        {
          title: 'Skills',
          text: catalog,
          sources: skills.map((skill) => skill.item),
          marks: [mark],
        },
      ];
}
