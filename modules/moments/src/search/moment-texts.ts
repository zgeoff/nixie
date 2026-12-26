import { UnreadableEventError, parseStored } from '@heynixie/kernel';
import type { JsonObject, MemoryProjection } from '@heynixie/kernel';
import type { SearchUseOptions } from '@heynixie/search';
import { z } from 'zod';
import { EDITED_KIND, WRITTEN_KIND } from '../constants.ts';
import { momentBodySchema } from '../state/build-moment-items.ts';

const storedVersion = z.object({ body: momentBodySchema });

export const MOMENT_TEXTS: SearchUseOptions = {
  declarations: [WRITTEN_KIND, EDITED_KIND].map((kind) => ({
    kind,
    vectors: (payload: JsonObject) => collectMomentTexts(kind, payload),
  })),
};

// Keep the current text in memory. Opening every body during a search would make even a
// nonmatch a source of the result, so forgetting it could erase the result too.
export function createMomentTexts() {
  const held = new Map<string, { eventID: string; seq: number; text: string }>();

  const projection: MemoryProjection = {
    name: 'moments.texts',
    kinds: [WRITTEN_KIND, EDITED_KIND],
    apply: (event) => {
      if ((held.get(event.subject.id)?.seq ?? 0) >= event.seq) {
        return;
      }

      const text = collectMomentTexts(event.kind, event.data).join('\n');

      held.set(event.subject.id, {
        eventID: event.eventID,
        seq: event.seq,
        text: normalizeText(text),
      });
    },
    forget: (event) => {
      if (held.get(event.subject.id)?.eventID === event.eventID) {
        held.delete(event.subject.id);
      }
    },
    clear: () => {
      held.clear();
    },
  };

  return {
    projection,
    rank: (ids: readonly string[], query: string) => {
      const words = query
        .split(/\s+/u)
        .map((word) => normalizeText(word))
        .filter(Boolean);

      return ids
        .map((id) => {
          const text = held.get(id)?.text ?? '';

          return { id, count: words.filter((word) => text.includes(word)).length };
        })
        .filter((entry) => entry.count > 0)
        .toSorted((left, right) => right.count - left.count)
        .map((entry) => entry.id);
    },
  };
}

function normalizeText(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('en-US').trim();
}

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
