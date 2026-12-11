import type { ToolOutcome } from '@heynixie/tools/definition';
import type { ItemIDStore } from '../types';
import { isWriteRefusal } from '../utils/error/is-write-refusal';
import type { RememberOutcome, WrittenItem } from './types';

// Runs a write and shapes its result for the model. A write that cites an event log.read cannot open
// changed nothing, and its result names each such event.
export async function runWriteCall(
  memory: Pick<ItemIDStore, 'readShortIDs'>,
  call: () => Promise<WrittenItem | RememberOutcome>,
  itemID: string | null = null,
): Promise<ToolOutcome> {
  try {
    const outcome = await call();

    if ('status' in outcome && outcome.status === 'unknown_event') {
      return {
        status: 'ok',
        result: {
          status: 'error',
          code: 'UNKNOWN_EVENT',
          eventIDs: outcome.eventIDs.map(String),
        },
        isError: true,
        refusalCode: 'UNKNOWN_EVENT',
      };
    }

    const shortIDs = await memory.readShortIDs([outcome.itemID]);

    return {
      status: 'ok',
      result: {
        status: 'applied',
        itemID: shortIDs.get(outcome.itemID) ?? outcome.itemID,
        version: outcome.version,
      },
    };
  } catch (error) {
    if (isWriteRefusal(error)) {
      return { status: 'error', message: await readShortIDMessage(memory, error.message, itemID) };
    }

    throw error;
  }
}

async function readShortIDMessage(
  memory: Pick<ItemIDStore, 'readShortIDs'>,
  message: string,
  itemID: string | null,
): Promise<string> {
  if (itemID === null) {
    return message;
  }

  const shortIDs = await memory.readShortIDs([itemID]);

  const shortID = shortIDs.get(itemID);

  return shortID === undefined ? message : message.replaceAll(itemID, shortID);
}
