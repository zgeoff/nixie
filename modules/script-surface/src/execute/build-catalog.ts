import type { ToolSpec } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import { pickFunctions } from '../functions/pick-functions.ts';
import { renderFunctionList } from '../list/render-function-list.ts';
import type { ExecuteParts } from './types.ts';

const LEAD =
  'These are the functions you may call, by area, each with its input. await nixie.scripts.help({ area }) gives every field of an area and what its functions return.';

// Every function that a script may call, of the operations that its thread is offered, as a part of
// execute's tool. Empty when there is none.
export function buildCatalog(
  parts: Pick<ExecuteParts, 'host' | 'listHiddenOperations'>,
  offered: readonly Listing[],
): Pick<ToolSpec, 'catalog'> {
  const picked = pickFunctions(offered, parts.listHiddenOperations());

  return picked.functions.size === 0
    ? {}
    : {
        catalog: {
          text: `${LEAD}\n\n${renderFunctionList(picked, parts.host)}`,
          names: [...picked.functions.keys()].map((path) => `nixie.${path}`),
        },
      };
}
