import type { PickedFunctions } from '../functions/pick-functions.ts';

// A description names other tools by the names that the regular tools have, which no script can call.
export function renderToolsAsFunctions(text: string, picked: PickedFunctions): string {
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
