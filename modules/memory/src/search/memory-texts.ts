import type { JsonObject } from '@heynixie/kernel';
import type { SearchUseOptions } from '@heynixie/search';
import { EDITED_KIND, WRITTEN_KIND } from '../constants.ts';
import { pickReadableBody } from './pick-readable-body.ts';

// What recall searches: keywords from an item's text and labels, and meaning from its text alone.
// Only the events that set a body carry text; retire, restore and pin never change it.
export const MEMORY_TEXTS: SearchUseOptions = {
  declarations: [WRITTEN_KIND, EDITED_KIND].map((kind) => ({
    kind,
    keywords: (payload: JsonObject) => {
      const body = pickReadableBody(kind, payload);

      return body === null ? null : [body.text, body.gist, body.topic, ...body.triggers].join('\n');
    },
    vectors: (payload: JsonObject) => pickReadableBody(kind, payload)?.text ?? null,
  })),
};
