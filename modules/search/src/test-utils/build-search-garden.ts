import { defineFeature } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { search } from '../service/search.ts';
import type { SearchDeclaration } from '../types.ts';

export interface SearchGardenOptions {
  // What the labels use declares in place of each bed's labels.
  readonly labels?: readonly SearchDeclaration[];

  // Whether the notes use keeps function words.
  readonly keepsFunctionWords?: true;
}

// A garden whose beds are searchable twice: by their note, and by each of their labels alone, under
// the name labels.
export function buildSearchGarden(options: SearchGardenOptions = {}) {
  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
    uses: {
      notes: search.use({
        ...(options.keepsFunctionWords === true ? { keepsFunctionWords: true } : {}),
        declarations: [{ kind: 'garden.planted', keywords: readNote, vectors: readNote }],
      }),
      labels: search.use({
        name: 'labels',
        declarations: options.labels ?? [
          { kind: 'garden.planted', keywords: readLabels, vectors: readLabels },
        ],
      }),
    },
  });

  return { feature: kit.feature({ operations: {} }), uses: kit.uses };
}

function readNote(payload: JsonObject): string | null {
  const note = payload['note'];

  return typeof note === 'string' ? note : null;
}

function readLabels(payload: JsonObject): readonly string[] | null {
  const labels = payload['labels'];

  return Array.isArray(labels) ? labels.filter((label) => typeof label === 'string') : null;
}
