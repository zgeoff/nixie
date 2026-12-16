import { CATALOG_SUBJECT_TYPE } from '../constants.ts';
import type { CatalogBlock, CatalogQuery, Skill } from '../types.ts';
import { renderSkillCatalog } from './render-skill-catalog.ts';

export interface SkillsContextOptions {
  readonly skills: readonly Skill[];

  // the most tokens the catalog may take; v1 gave it 2% of the model's context window
  readonly capTokens: number;
}

// The model loop's context reader for the skill catalog. It gives the catalog once, and again only
// when a compaction or a forget drops it, or when the skills change.
export function skillsContext(
  options: SkillsContextOptions,
): (query: CatalogQuery, signal: AbortSignal) => Promise<readonly CatalogBlock[]> {
  const catalog = renderSkillCatalog(options.skills, options.capTokens);

  if (catalog === null) {
    return () => Promise.resolve([]);
  }

  const source = {
    type: CATALOG_SUBJECT_TYPE,
    id: new Bun.CryptoHasher('sha256').update(catalog).digest('hex'),
  };

  return (query) => {
    const isGiven = query.given.some(
      (given) => given.type === source.type && given.id === source.id,
    );

    const blocks = isGiven ? [] : [{ title: 'Skills', text: catalog, sources: [source] }];

    return Promise.resolve(blocks);
  };
}
