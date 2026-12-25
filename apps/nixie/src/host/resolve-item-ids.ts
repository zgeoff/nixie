import type { HostAction } from '@heynixie/contract/host';
import { MEMORY_ITEM_TYPE } from '@heynixie/memory';
import { isOneOf } from '@zgeoff/std';
import { z } from 'zod';
import { HOST_MEMORY_ACTIONS } from '../start/constants.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';

const namedItemsSchema = z.object({
  itemID: z.string().optional(),
  itemIDs: z.array(z.string()).optional(),
});

const namingSchema = z.record(z.string(), z.json()).and(namedItemsSchema);

// The user types a fact's short ID, as the pages show it, and memory's operations take the whole one.
// An ID that is no fact's short ID goes on as typed.
export async function resolveItemIDs(
  shortIDs: Pick<NixieHost['host']['shortIDs'], 'resolve'>,
  action: HostAction,
): Promise<HostAction> {
  if (!isOneOf(action.operation, HOST_MEMORY_ACTIONS)) {
    return action;
  }

  const naming = namingSchema.safeParse(action.input);

  if (!naming.success) {
    return action;
  }

  const resolveID = async (typed: string): Promise<string> => {
    const subject = await shortIDs.resolve(typed);

    return subject?.type === MEMORY_ITEM_TYPE ? subject.id : typed;
  };

  const { itemID, itemIDs, ...rest } = naming.data;

  const wholeIDs = await Promise.all((itemIDs ?? []).map((typed) => resolveID(typed)));

  return {
    operation: action.operation,
    input: {
      ...rest,
      ...(itemID === undefined ? {} : { itemID: await resolveID(itemID) }),
      ...(itemIDs === undefined ? {} : { itemIDs: wholeIDs }),
    },
  };
}
