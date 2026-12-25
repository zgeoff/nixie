import { isListed } from '../lists/is-listed.ts';
import type { AnySkill, CatalogBlock, ListedCatalogQuery } from '../types.ts';
import { buildShownCatalog } from './build-shown-catalog.ts';
import { renderListedSkillCatalog } from './render-listed-skill-catalog.ts';

export interface SkillsContextOptions {
  // the skills in force, from the committed state
  readonly list: () => readonly AnySkill[];
}

// The model loop's context reader for the skill catalog. It gives a thread's model the catalog once,
// and again only when a compaction or a forget drops it, or when the skills change.
export function skillsContext(
  options: SkillsContextOptions,
): (query: ListedCatalogQuery, signal: AbortSignal) => Promise<readonly CatalogBlock[]> {
  return (query) => Promise.resolve(collectCatalogBlocks(options, query));
}

const CATALOG_SHARE = 0.02;

function collectCatalogBlocks(
  options: SkillsContextOptions,
  query: ListedCatalogQuery,
): readonly CatalogBlock[] {
  const skills = options.list().filter((skill) => isListed(query.listed, skill));
  const missing = collectMissingNames(query.listed, skills);

  const catalog = renderListedSkillCatalog(
    skills,
    missing,
    Math.floor(query.contextWindow * CATALOG_SHARE),
  );

  if (catalog === null) {
    return [];
  }

  const shownItem = buildShownCatalog(skills, missing);
  const isGiven = query.givenItems.includes(shownItem);

  return isGiven
    ? []
    : [
        {
          title: 'Skills',
          text: catalog,
          sources: skills.flatMap((skill) => skill.item ?? []),
          shownItems: [shownItem],
        },
      ];
}

// The names of a thread's own list that no skill has any more, once each, in name order.
function collectMissingNames(
  listed: ListedCatalogQuery['listed'],
  skills: readonly AnySkill[],
): readonly string[] {
  if (listed === null || listed === 'all') {
    return [];
  }

  const found = new Set(skills.map((skill) => skill.name));

  return [...new Set(listed)].filter((name) => !found.has(name)).toSorted();
}
