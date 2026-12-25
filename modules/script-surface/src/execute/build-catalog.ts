import type { OfferedOperation, ToolSpec } from '@heynixie/agent';
import type { PickedFunctions } from '../functions/pick-functions.ts';
import type { HelpWords } from '../help/render-help.ts';
import { renderFunctionList } from '../list/render-function-list.ts';

// What a script may call, of the operations that its thread is offered, as a part of execute's tool. It
// names each function, shown or not, so the news tells of one that comes or goes.
export function buildCatalog(
  picked: PickedFunctions,
  offered: readonly OfferedOperation[],
  view: HelpWords,
): Pick<ToolSpec, 'catalog'> {
  const startsLoaded = new Set(
    offered.filter((one) => one.startsLoaded).map((one) => one.listing.operation),
  );

  return picked.functions.size === 0
    ? {}
    : {
        catalog: {
          text: renderFunctionList(picked, startsLoaded, view),
          names: [...picked.functions.keys()].map((path) => `nixie.${path}`),
        },
      };
}
