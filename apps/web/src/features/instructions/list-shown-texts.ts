import { TEMPLATE_PART } from './constants.ts';
import { formatPartName } from './format-part-name.ts';
import type { PromptRead, ShownText } from './types.ts';

// Every text of a prompt in its order, the layout last.
export function listShownTexts(read: PromptRead): readonly ShownText[] {
  return [
    ...read.parts.map((part) => ({
      part: part.name,
      label: formatPartName(part.name),
      builtIn: part.builtIn,
      yours: part.yours,
      values: part.values,
    })),
    {
      part: TEMPLATE_PART,
      label: formatPartName(TEMPLATE_PART),
      builtIn: read.template.builtIn,
      yours: read.template.yours,
      values: read.template.values,
    },
  ];
}
