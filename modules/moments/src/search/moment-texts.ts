import { UnreadableEventError, parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import type { SearchUseOptions } from '@heynixie/search';
import { z } from 'zod';
import { EDITED_KIND, WRITTEN_KIND } from '../constants.ts';
import { momentBodySchema } from '../state/build-moment-items.ts';

const storedVersion = z.object({ body: momentBodySchema });

// A search finds a moment by the words of its title, note and reflections together, and by the meaning
// of each alone.
export const MOMENT_TEXTS: SearchUseOptions = {
  declarations: [WRITTEN_KIND, EDITED_KIND].map((kind) => {
    const collectTexts = (payload: JsonObject) => collectMomentTexts(kind, payload);

    return {
      kind,
      keywords: (payload: JsonObject) => collectTexts(payload).join('\n'),
      vectors: collectTexts,
    };
  }),
};

// A version that can't be read gives no text, so an older one never finds the moment in its place.
function collectMomentTexts(kind: string, payload: JsonObject): readonly string[] {
  try {
    const body = parseStored(kind, storedVersion, payload).body;

    return [
      body.title,
      ...(body.note === null ? [] : [body.note.text]),
      ...body.reflections.map((reflection) => reflection.text),
    ];
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return [];
    }

    throw error;
  }
}
