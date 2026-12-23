import { DISCARDS_KEY, MESSAGE_PREFIX } from './constants.ts';
import { parseUnsentMessage } from './parse-unsent-message.ts';
import type { TabStorage, UnsentMessage } from './types.ts';

const keptDiscards = 500;

export interface UnsentStore {
  // every message that waits, in the order you wrote them
  readonly list: () => readonly UnsentMessage[];

  // Keeps the message in this page alone.
  readonly hold: (message: UnsentMessage) => void;

  // Keeps the message over a reload, or in this page alone when the browser won't store it.
  readonly put: (message: UnsentMessage) => void;

  // Changes a message that is still there.
  readonly update: (clientActionID: string, change: Partial<UnsentMessage>) => void;
  readonly remove: (clientActionID: string) => void;

  // Removes the message, and tells every tab never to send it.
  readonly discard: (clientActionID: string) => void;
  readonly isStored: (clientActionID: string) => boolean;
}

// The unsent messages of this browser. Each has a key of its own, so two tabs that write at once
// lose nothing of each other's.
export function createUnsentStore(storage: TabStorage): UnsentStore {
  const held = new Map<string, UnsentMessage>();

  const list = (): readonly UnsentMessage[] => {
    const discarded = new Set(readDiscards(storage));

    const stored = storage
      .listKeys(MESSAGE_PREFIX)
      .map((key) => parseUnsentMessage(storage.read(key) ?? ''))
      .filter((message) => message !== null)
      .filter((message) => !held.has(message.clientActionID));

    return [...stored, ...held.values()]
      .filter((message) => !discarded.has(message.clientActionID))
      .toSorted((first, second) => first.order - second.order);
  };

  const put = (message: UnsentMessage): void => {
    const isStored = storage.write(
      `${MESSAGE_PREFIX}${message.clientActionID}`,
      JSON.stringify(message),
    );

    if (isStored) {
      held.delete(message.clientActionID);
    } else {
      held.set(message.clientActionID, message);
    }
  };

  const remove = (clientActionID: string): void => {
    held.delete(clientActionID);
    storage.remove(`${MESSAGE_PREFIX}${clientActionID}`);
  };

  return {
    list,
    put,
    remove,
    hold: (message) => {
      held.set(message.clientActionID, message);
    },
    update: (clientActionID, change) => {
      const message = list().find((candidate) => candidate.clientActionID === clientActionID);

      if (message === undefined) {
        return;
      }

      if (held.has(clientActionID)) {
        held.set(clientActionID, { ...message, ...change });
      } else {
        put({ ...message, ...change });
      }
    },
    discard: (clientActionID) => {
      const discards = [...readDiscards(storage), clientActionID].slice(-keptDiscards);

      storage.write(DISCARDS_KEY, JSON.stringify(discards));

      remove(clientActionID);
    },
    isStored: (clientActionID) => !held.has(clientActionID),
  };
}

function readDiscards(storage: TabStorage): readonly string[] {
  try {
    const listed: unknown = JSON.parse(storage.read(DISCARDS_KEY) ?? '[]');

    return Array.isArray(listed) ? listed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
