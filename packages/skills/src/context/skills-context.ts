import { CATALOG_SUBJECT_TYPE } from '../constants.ts';
import type { CatalogBlock, CatalogQuery, SkillsListPorts } from '../types.ts';
import { renderSkillCatalog } from './render-skill-catalog.ts';

export interface SkillsContextOptions extends SkillsListPorts {
  // the model's context window in tokens; the catalog gets 2% of it, as in v1
  readonly contextWindow: number;
}

const CATALOG_SHARE = 0.02;

// The model loop's context reader for the skill catalog. It gives the conversation's model the
// catalog once, and again only when a compaction or a forget drops it, or when the skills change.
export function skillsContext(
  options: SkillsContextOptions,
): (query: CatalogQuery, signal: AbortSignal) => Promise<readonly CatalogBlock[]> {
  return async (query) => {
    if (query.threadID !== options.conversationThreadID) {
      return [];
    }

    const listed = await options.callList();

    if (listed.kind !== 'done') {
      throw new Error(`skills.list ended ${listed.kind}: ${JSON.stringify(listed)}`);
    }

    const catalog = renderSkillCatalog(
      listed.value.skills,
      Math.floor(options.contextWindow * CATALOG_SHARE),
    );

    if (catalog === null) {
      return [];
    }

    const source = {
      type: CATALOG_SUBJECT_TYPE,
      id: new Bun.CryptoHasher('sha256').update(catalog).digest('hex'),
    };

    const isGiven = query.given.some(
      (given) => given.type === source.type && given.id === source.id,
    );

    return isGiven ? [] : [{ title: 'Skills', text: catalog, sources: [source] }];
  };
}
