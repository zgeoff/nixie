import type { RefusedPlace, RefusedPlaces } from '../propose/collect-refused-places.ts';
import { renderPlaces } from './render-places.ts';

// What a deny keeps from a task, as its card and the assistant read it. Where only some of its tools are
// refused, each of them is named.
export function renderRefusedPlaces(refused: RefusedPlaces): readonly string[] {
  return [
    ...refused.kinds.map((one) => `every ${one.place}${renderTools(one)}`),
    ...refused.lines.map((one) => `${renderPlaces([one.place])}${renderTools(one)}`),
  ];
}

function renderTools(refused: RefusedPlace): string {
  return refused.tools === null ? '' : ` for ${refused.tools.join(' and ')}`;
}
