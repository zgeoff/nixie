import type { OfferedOperation, ToolSpec } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import { pickFunctions } from '../functions/pick-functions.ts';
import { renderFunctionList } from '../list/render-function-list.ts';
import type { ExecuteParts } from './types.ts';

// What a script may call, of the operations that its thread is offered, as a part of execute's tool. It
// names each function, shown or not, so the news tells of one that comes or goes.
export function buildCatalog(
  parts: Pick<ExecuteParts, 'host' | 'listHiddenOperations'>,
  offered: readonly OfferedOperation[],
  worded: readonly OfferedOperation[],
): Pick<ToolSpec, 'catalog'> {
  const picked = pickFunctions(
    offered.map((one) => pickWorded(one.listing, worded)),
    parts.listHiddenOperations(),
  );

  const startsLoaded = new Set(
    offered.filter((one) => one.startsLoaded).map((one) => one.listing.operation),
  );

  return picked.functions.size === 0
    ? {}
    : {
        catalog: {
          text: renderFunctionList(picked, startsLoaded, parts.host),
          names: [...picked.functions.keys()].map((path) => `nixie.${path}`),
        },
      };
}

function pickWorded(listing: Listing, worded: readonly OfferedOperation[]): Listing {
  const tool = worded.find((one) => one.listing.operation === listing.operation)?.listing;

  return tool === undefined
    ? listing
    : { ...listing, toolName: tool.toolName, description: tool.description };
}
