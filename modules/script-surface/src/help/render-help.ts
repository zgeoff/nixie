import type { ModelWords } from '@heynixie/agent';
import type { PickedFunctions } from '../functions/pick-functions.ts';
import { renderType } from './render-type.ts';

// What one area can do: each function with its description, its input and what it returns. With no
// area, or one that nixie doesn't have, it names the areas.
export function renderHelp(
  picked: PickedFunctions,
  area: string | null,
  words: Pick<ModelWords, 'buildSchema'>,
): string {
  const paths = [...picked.functions.keys(), ...picked.clashes.map((clash) => clash.path)];
  const areas = [...new Set(paths.map((path) => getArea(path)))].toSorted();

  if (area === null || !areas.includes(area)) {
    const missing = area === null ? '' : `nixie has no area named ${area}. `;

    return `${missing}The areas are ${areas.join(', ')}. nixie.scripts.help({ area }) gives the functions of one.`;
  }

  const functions = [...picked.functions]
    .filter(([path]) => getArea(path) === area)
    .map(([path, listing]) => {
      const input = renderType(words.buildSchema(listing.input));
      const output = renderType(words.buildSchema(listing.output));

      return `// ${listing.description}\nnixie.${path}(${input}): Promise<${output}>`;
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
