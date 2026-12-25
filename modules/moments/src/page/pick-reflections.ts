import { match } from 'ts-pattern';
import type { Reflection } from '../state/build-moment-items.ts';
import type { MomentCursor } from '../types.ts';
import { measureJSON } from './measure-json.ts';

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
  const left = match(cursor)
    .with({ kind: 'start' }, () => reflections)
    .with({ kind: 'reflection' }, (after) =>
      reflections.slice(reflections.findIndex((one) => one.reflectionID === after.afterID) + 1),
    )
    .with({ kind: 'entry' }, () => [])
    .exhaustive();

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
