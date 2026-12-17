import type { JsonObject } from '@heynixie/kernel';
import type { SearchOwner } from '@heynixie/search';
import { EDITED_KIND, WRITTEN_KIND } from '../constants.ts';
import { itemBodySchema } from '../items/build-memory-items.ts';

// What memory asks search to index: keywords from an item's text and labels, and meaning from its
// text alone. Only the events that set a body carry text; retire, restore and pin never change it.
export const MEMORY_SEARCH_OWNER: SearchOwner = {
  owner: 'memory',
  declarations: [WRITTEN_KIND, EDITED_KIND].map((kind) => ({
    kind,
    keywords: (payload: JsonObject) => {
      const body = itemBodySchema.safeParse(payload['body']);

      return body.success
        ? [body.data.text, body.data.gist, body.data.topic, ...body.data.triggers].join('\n')
        : null;
    },
    vectors: (payload: JsonObject) => {
      const body = itemBodySchema.safeParse(payload['body']);

      return body.success ? body.data.text : null;
    },
  })),
};
