import type { MemoryProjection } from '@heynixie/kernel';
import { EDITED_KIND, WRITTEN_KIND } from '../constants.ts';
import { pickReadableBody } from '../search/pick-readable-body.ts';
import { sliceCodePoints } from '../utils/slice-code-points.ts';

interface ItemLabels {
  readonly gist: string;
  readonly topic: string;
}

interface HeldLabels extends ItemLabels {
  // The whole text of an item without a gist, which each read scrubs before it cuts it.
  readonly text: string;
  readonly eventID: string;
  readonly seq: number;
}

export interface MemoryLabels {
  readonly projection: MemoryProjection;

  // The labels of an item's current version, or null for one that is forgotten or can't be read.
  readonly find: (itemID: string) => ItemLabels | null;
  readonly listTopics: () => readonly string[];
}

const GIST_FROM_TEXT = 80;

// Each item's gist and topic, held in memory after each commit and rebuilt by the replay at start,
// because no table may hold words. An imported item without a gist goes by the start of its text.
export function createMemoryLabels(scrubText: (text: string) => string): MemoryLabels {
  const held = new Map<string, HeldLabels>();

  return {
    find: (itemID) => {
      const labels = held.get(itemID);

      return labels === undefined
        ? null
        : {
            gist: labels.gist || sliceCodePoints(scrubText(labels.text), 0, GIST_FROM_TEXT),
            topic: labels.topic,
          };
    },
    listTopics: () => [...held.values()].map((labels) => labels.topic),
    projection: {
      name: 'memory.labels',
      kinds: [WRITTEN_KIND, EDITED_KIND],
      apply: (event) => {
        if ((held.get(event.subject.id)?.seq ?? 0) >= event.seq) {
          return;
        }

        const body = pickReadableBody(event.kind, event.data);

        if (body === null) {
          held.delete(event.subject.id);
        } else {
          held.set(event.subject.id, {
            gist: body.gist,
            text: body.gist === '' ? body.text : '',
            topic: body.topic,
            eventID: event.eventID,
            seq: event.seq,
          });
        }
      },
      forget: (event) => {
        if (held.get(event.subject.id)?.eventID === event.eventID) {
          held.delete(event.subject.id);
        }
      },
      clear: () => {
        held.clear();
      },
    },
  };
}
