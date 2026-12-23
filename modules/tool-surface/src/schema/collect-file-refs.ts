import type { FileRef, PictureRegion } from '@heynixie/agent';
import { collectMarkedValues } from '@heynixie/kernel';
import type { MarkedValue } from '@heynixie/kernel';
import { z } from 'zod';
import { findValueAt } from './find-value-at.ts';

export interface FileRefs {
  // The files that a value only names.
  readonly files: readonly FileRef[];

  // Those whose field is there for the reader to see.
  readonly pictures: readonly FileRef[];
}

// The stored files that a value names, by its schema's marks, with their full IDs. A place that several
// parts of the schema mark counts once, as shown when any of them shows it.
export function collectFileRefs(schema: unknown, value: unknown): FileRefs {
  const files = new Map<string, FileRef>();
  const pictures = new Map<string, FileRef>();

  for (const marked of collectMarkedValues(schema, value)) {
    if (marked.mark.kind !== 'file' || typeof marked.value !== 'string') {
      continue;
    }

    const place = JSON.stringify([marked.path, marked.isName]);

    if (marked.mark.isShown) {
      pictures.set(place, { fileID: marked.value, ...pickRegion(value, marked.path) });
    } else {
      files.set(place, { fileID: marked.value });
    }
  }

  return {
    files: [...files].flatMap(([place, file]) => (pictures.has(place) ? [] : [file])),
    pictures: [...pictures.values()],
  };
}

const region = z.object({
  left: z.number(),
  top: z.number(),
  width: z.number(),
  height: z.number(),
});

// A region beside the file is the part of the picture to show.
function pickRegion(
  value: unknown,
  path: MarkedValue['path'],
): { readonly region?: PictureRegion } {
  const beside = [...path.slice(0, -1).map(String), 'region'];
  const parsed = region.safeParse(findValueAt(value, beside));

  return parsed.success ? { region: parsed.data } : {};
}
