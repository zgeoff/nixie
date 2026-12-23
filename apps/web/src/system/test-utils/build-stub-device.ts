import type { TabStorage } from '../unsent/types.ts';

export interface StubDevice {
  // A tab of the browser, with the storage it shares with the others.
  readonly buildTab: () => TabStorage;

  // Every text the browser stores, by key.
  readonly texts: Map<string, string>;

  // The files it keeps, by ID. A test clears it as a browser does that needs room.
  readonly files: Map<string, readonly File[]>;

  // What the browser refuses to write from now on.
  readonly refuses: { texts: boolean; files: boolean };
}

// One browser in memory. A reload opens a new tab on it.
export function buildStubDevice(): StubDevice {
  const texts = new Map<string, string>();
  const files = new Map<string, readonly File[]>();

  const refuses = { texts: false, files: false };

  const tabs = new Set<{ readonly onChange: () => void }>();
  const queues = new Map<string, Promise<void>>();

  // The other tabs hear of a change after the one that made it goes on.
  const announce = (own: ReadonlySet<() => void>): void => {
    queueMicrotask(() => {
      for (const tab of tabs) {
        if (!own.has(tab.onChange)) {
          tab.onChange();
        }
      }
    });
  };

  const buildTab = (): TabStorage => {
    const own = new Set<() => void>();

    return {
      read: (key) => texts.get(key) ?? null,
      listKeys: (prefix) => [...texts.keys()].filter((key) => key.startsWith(prefix)),
      write: (key, text) => {
        if (refuses.texts) {
          return false;
        }

        texts.set(key, text);

        announce(own);

        return true;
      },
      remove: (key) => {
        texts.delete(key);

        announce(own);
      },
      subscribe: (onChange) => {
        const tab = { onChange };

        own.add(onChange);
        tabs.add(tab);

        return () => {
          own.delete(onChange);
          tabs.delete(tab);
        };
      },
      runExclusive: (name, work) => {
        const previous = queues.get(name) ?? Promise.resolve();
        const next = runAfter(previous, work);

        queues.set(name, next);

        return next;
      },
      files: {
        write: (id, given) => {
          if (refuses.files) {
            return Promise.reject(new Error('the browser has no room'));
          }

          files.set(id, given);

          return Promise.resolve();
        },
        read: (id) => Promise.resolve(files.get(id) ?? []),
        remove: (id) => {
          files.delete(id);

          return Promise.resolve();
        },
        clear: () => {
          files.clear();

          return Promise.resolve();
        },
      },
    };
  };

  return { buildTab, texts, files, refuses };
}

async function runAfter(previous: Promise<void>, work: () => Promise<void>): Promise<void> {
  await previous;
  await work();
}
