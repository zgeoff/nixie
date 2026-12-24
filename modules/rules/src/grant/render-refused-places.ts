import type { RefusedPlaces } from '../propose/collect-refused-places.ts';
import { renderPlaces } from './render-places.ts';

// What a deny keeps from a task, as its card and the assistant read it.
export function renderRefusedPlaces(refused: RefusedPlaces): readonly string[] {
  return [
    ...refused.kinds.map((kind) => `every ${kind}`),
    ...refused.lines.map((line) => renderPlaces([line])),
  ];
}
