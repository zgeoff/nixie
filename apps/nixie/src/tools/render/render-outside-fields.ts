import { buildReplacedValue } from '../translate/build-replaced-value.ts';
import type { MeaningSlot } from '../types.ts';
import { renderFenced } from './render-fenced.ts';

// Each outside field reads as a reference in the JSON, and its text follows in a fenced block of its
// own that names the field, so names, IDs and structure stay as they are and outside text can't
// pass as nixie's. An empty string holds nothing to fence, so it stays inline.
export function renderOutsideFields(
  value: unknown,
  slots: readonly MeaningSlot[],
  fence: string,
): string {
  const blocks = slots
    .filter((slot) => slot.value !== '')
    .map((slot, index) => ({ slot, fence: `${fence}-${String(index + 1)}` }));

  const shown = buildReplacedValue(
    value,
    blocks.map((block) => ({
      path: block.slot.path,
      value: `(text from outside nixie, in the block fenced ${block.fence})`,
    })),
  );

  return [
    JSON.stringify(shown),
    ...blocks.map((block) =>
      renderFenced({
        tag: 'tool-result',
        attributes: { source: 'untrusted', field: block.slot.path.join('.') },
        text:
          typeof block.slot.value === 'string'
            ? block.slot.value
            : JSON.stringify(block.slot.value),
        fence: block.fence,
      }),
    ),
  ].join('\n');
}
