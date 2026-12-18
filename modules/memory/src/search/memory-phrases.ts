import type { JsonObject } from '@heynixie/kernel';
import type { SearchableOptions } from '@heynixie/search';
import { EDITED_KIND, WRITTEN_KIND } from '../constants.ts';
import { itemBodySchema } from '../items/build-memory-items.ts';

// What brings an item to mind before a turn: each of its phrases alone, by words and by meaning.
export const MEMORY_PHRASES: SearchableOptions = {
  name: 'phrases',
  declarations: [WRITTEN_KIND, EDITED_KIND].map((kind) => ({
    kind,
    keywords: collectPhrases,
    vectors: collectPhrases,
  })),
};

// An item with no phrases gives an empty list, so an edit that drops them empties its entry too.
function collectPhrases(payload: JsonObject): readonly string[] | null {
  const body = itemBodySchema.safeParse(payload['body']);

  return body.success ? body.data.triggers : null;
}
