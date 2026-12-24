import { fillOwnerText } from '@heynixie/agent';
import type { ModelWords } from '@heynixie/agent';
import type { PickedFunctions } from '../functions/pick-functions.ts';
import { renderType } from './render-type.ts';

export interface HelpWords {
  readonly words: Pick<ModelWords, 'buildSchema'>;
  readonly ownerName: string;
}

// What one area can do: each function with its description, its input and what it returns. With no
// area, or one that nixie doesn't have, it names the areas.
export function renderHelp(picked: PickedFunctions, area: string | null, view: HelpWords): string {
  const paths = [...picked.functions.keys(), ...picked.clashes.map((clash) => clash.path)];
  const areas = [...new Set(paths.map((path) => getArea(path)))].toSorted();

  if (area === null || !areas.includes(area)) {
    const missing = area === null ? '' : `nixie has no area named ${area}. `;

    return `${missing}The areas are ${areas.join(', ')}. nixie.scripts.help({ area }) gives the functions of one.`;
  }

  const functions = [...picked.functions]
    .filter(([path]) => getArea(path) === area)
    .map(([path, listing]) => {
      const input = renderType(view.words.buildSchema(listing.input));
      const output = renderType(view.words.buildSchema(listing.output));
      const text = `// ${listing.description}\nnixie.${path}(${input}): Promise<${output}>`;

      return listing.isFromOutside
        ? text
        : renderToolsAsFunctions(fillOwnerText(text, view.ownerName), picked);
    });

  const clashes = picked.clashes
    .filter((clash) => getArea(clash.path) === area)
    .map(
      (clash) =>
        `// nixie.${clash.path} would stand for ${clash.operations.join(' and ')}, so a script has neither.`,
    );

  return [...functions, ...clashes].join('\n\n');
}

function getArea(path: string): string {
  return path.slice(0, path.indexOf('.'));
}

// A description names other tools by the names that the regular tools have, which no script can call.
function renderToolsAsFunctions(text: string, picked: PickedFunctions): string {
  const paths = new Map(
    [...picked.functions].flatMap(([path, listing]) =>
      listing.isFromOutside ? [] : [[listing.toolName, path] as const],
    ),
  );

  return text.replaceAll(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/gu, (name) => {
    const path = paths.get(name);

    return path === undefined ? name : `nixie.${path}`;
  });
}
