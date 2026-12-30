import { isRecord } from '@zgeoff/std';
import { sortValues } from '../utils/sort-values.ts';
import { DISCARDS_KEY, KEPT_POSTS, MESSAGE_PREFIX, POSTED_KEY } from './constants.ts';
import { parseUnsentMessage } from './parse-unsent-message.ts';
import type { TabStorage, UnsentMessage, UnsentPost } from './types.ts';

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

  // Removes a message that nixie posted, and tells every tab what it became.
  readonly settle: (clientActionID: string, post: UnsentPost) => void;

  // what a message became that any tab posted lately, or null
  readonly readPost: (clientActionID: string) => UnsentPost | null;
}

// The unsent messages of this browser. Each has a key of its own, so two tabs that write at once
// lose nothing of each other's.
export function createUnsentStore(storage: TabStorage): UnsentStore {
  const held = new Map<string, UnsentMessage>();

  const listAll = (): readonly UnsentMessage[] => {
    const stored = storage
      .listKeys(MESSAGE_PREFIX)
      .map((key) => parseUnsentMessage(storage.read(key) ?? ''))
      .filter((message) => message !== null)
      .filter((message) => !held.has(message.clientActionID));

    return [...stored, ...held.values()];
  };

  const list = (): readonly UnsentMessage[] => {
    const discarded = new Set(readDiscards(storage));

    return sortValues(
      listAll().filter((message) => !discarded.has(message.filesID)),
      (first, second) => first.order - second.order,
    );
  };

  const remove = (clientActionID: string): void => {
    held.delete(clientActionID);
    storage.remove(`${MESSAGE_PREFIX}${clientActionID}`);
  };

  const put = (message: UnsentMessage, previous: string | null = null): void => {
    const key = `${MESSAGE_PREFIX}${message.clientActionID}`;
    const isStored = storage.write(key, JSON.stringify(message));

    if (isStored) {
      held.delete(message.clientActionID);

      // another tab may have discarded it since this one read it
      if (readDiscards(storage).includes(message.filesID)) {
        remove(message.clientActionID);
      }
    } else {
      if (previous !== null) {
        if (storage.read(key) !== previous) {
          return;
        }

        storage.remove(key);
      }

      held.set(message.clientActionID, message);
    }
  };

  return {
    list,
    put,
    remove,
    hold: (message) => {
      held.set(message.clientActionID, message);
    },
    update: (clientActionID, change) => {
      const local = held.get(clientActionID);

      const previous =
        local === undefined ? storage.read(`${MESSAGE_PREFIX}${clientActionID}`) : null;

      const message = local ?? parseUnsentMessage(previous ?? '');

      if (
        message?.clientActionID !== clientActionID ||
        readDiscards(storage).includes(message.filesID)
      ) {
        return;
      }

      if (local === undefined) {
        put({ ...message, ...change }, previous);
      } else {
        held.set(clientActionID, { ...message, ...change });
      }
    },
    discard: (clientActionID) => {
      const message = list().find((candidate) => candidate.clientActionID === clientActionID);

      // the first ID stays the same when the message takes a new one
      const id = message?.filesID ?? clientActionID;
      const discards = [...readDiscards(storage), id].slice(-keptDiscards);

      storage.write(DISCARDS_KEY, JSON.stringify(discards));

      for (const candidate of listAll()) {
        if (candidate.filesID === id) {
          remove(candidate.clientActionID);
        }
      }
    },
    isStored: (clientActionID) => !held.has(clientActionID),
    settle: (clientActionID, post) => {
      const posts = [...readPosts(storage), { clientActionID, ...post }].slice(-KEPT_POSTS);

      // before the message goes, so no tab finds it gone without word
      storage.write(POSTED_KEY, JSON.stringify(posts));

      remove(clientActionID);
    },
    readPost: (clientActionID) => {
      const post = readPosts(storage).find((kept) => kept['clientActionID'] === clientActionID);

      return post === undefined
        ? null
        : { value: post['value'], isEarlier: post['isEarlier'] === true };
    },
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

function readPosts(storage: TabStorage): readonly Record<string, unknown>[] {
  try {
    const listed: unknown = JSON.parse(storage.read(POSTED_KEY) ?? '[]');

    return Array.isArray(listed) ? listed.filter((post) => isRecord(post)) : [];
  } catch {
    return [];
  }
}
