import type { Reflection } from '../state/build-moment-items.ts';
import type { EntryPlace } from '../types.ts';
import { measureJSON } from './measure-json.ts';

// Where a page of a moment goes on: after a reflection, or after a place in the log. A reflection
// cursor with no ID starts at the first.
export type MomentCursor =
  | { readonly kind: 'start' }
  | { readonly kind: 'reflection'; readonly afterID: string }
  | { readonly kind: 'entry'; readonly after: EntryPlace };

export const CURSOR_PATTERN = /^(?:r[\w-]{0,64}|\d{1,15}(?:\.-?\d{1,9})?)$/u;

// The input's pattern already holds after to one of the two forms.
export function pickMomentCursor(after: string | undefined): MomentCursor {
  if (after === undefined) {
    return { kind: 'start' };
  }

  if (after.startsWith('r')) {
    return { kind: 'reflection', afterID: after.slice(1) };
  }

  const [seq, position] = after.split('.');

  return { kind: 'entry', after: { seq: Number(seq), position: Number(position ?? 0) } };
}

export function formatEntryCursor(place: EntryPlace): string {
  return place.position === 0 ? String(place.seq) : `${place.seq}.${place.position}`;
}

export interface ReflectionsRoom {
  readonly maxBytes: number;

  // Whether nothing else is on the page, so the first one goes on it whatever its size.
  readonly isFirstForced: boolean;
}

export interface ReflectionsPage {
  readonly shown: readonly Reflection[];
  readonly usedBytes: number;

  // The cursor of the next page when some are left, or null.
  readonly next: string | null;
}

// The reflections after the cursor that fit the bytes. One goes on the page even when it is too long
// for it, unless something else is there. After a reflection that is gone, they start again at the
// first, so a reader may see one twice and never misses one.
export function pickReflections(
  reflections: readonly Reflection[],
  cursor: MomentCursor,
  room: ReflectionsRoom,
): ReflectionsPage {
  if (cursor.kind === 'entry') {
    return { shown: [], usedBytes: 0, next: null };
  }

  const start =
    cursor.kind === 'start'
      ? 0
      : reflections.findIndex((one) => one.reflectionID === cursor.afterID) + 1;

  const left = reflections.slice(start);
  const shown: Reflection[] = [];
  let usedBytes = 0;

  for (const reflection of left) {
    const bytes = measureJSON(reflection) + 1;

    if (usedBytes + bytes > room.maxBytes && (shown.length > 0 || !room.isFirstForced)) {
      const last = shown.at(-1)?.reflectionID ?? '';

      return { shown, usedBytes, next: `r${last}` };
    }

    shown.push(reflection);

    usedBytes += bytes;
  }

  return { shown, usedBytes, next: null };
}
