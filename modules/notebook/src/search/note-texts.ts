import type { JsonObject } from '@heynixie/kernel';
import type { SearchUseOptions } from '@heynixie/search';
import { EDITED_KIND, WRITTEN_KIND } from '../constants.ts';
import { getNoteText } from '../notes/get-note-text.ts';
import { pickReadableContent } from '../notes/pick-readable-content.ts';

// A note is found by its title, its tags and its text or checklist, by words and by meaning.
export const NOTE_TEXTS: SearchUseOptions = {
  declarations: [WRITTEN_KIND, EDITED_KIND].map((kind) => {
    const getSearchText = (payload: JsonObject) => {
      const content = pickReadableContent(kind, payload);

      return content === null
        ? []
        : [content.title, content.tags.join(' '), getNoteText(content)].join('\n');
    };

    return { kind, keywords: getSearchText, vectors: getSearchText };
  }),
};
