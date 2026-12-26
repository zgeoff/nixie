import { readUnsentFiles } from './read-unsent-files.ts';
import { runFilesRequest } from './run-files-request.ts';
import type { TabStorage } from './types.ts';

// The browser's own storage, its database for files, and its lock across tabs.
export const browserTabStorage: TabStorage = {
  read: (key) => {
    try {
      return globalThis.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  listKeys: (prefix) => {
    try {
      return Object.keys(globalThis.localStorage).filter((key) => key.startsWith(prefix));
    } catch {
      return [];
    }
  },
  write: (key, text) => {
    try {
      globalThis.localStorage.setItem(key, text);

      return true;
    } catch {
      return false;
    }
  },
  remove: (key) => {
    try {
      globalThis.localStorage.removeItem(key);
    } catch {
      // a browser that refuses its storage holds nothing to remove
    }
  },
  subscribe: (onChange) => {
    globalThis.addEventListener('storage', onChange);

    return () => {
      globalThis.removeEventListener('storage', onChange);
    };
  },
  runExclusive: async (name, work) => {
    await globalThis.navigator.locks.request(name, work);
  },
  files: {
    write: async (id, files) => {
      await runFilesRequest('readwrite', (store) => store.put([...files], id));
    },
    read: readUnsentFiles,
    remove: async (id) => {
      await runFilesRequest('readwrite', (store) => store.delete(id));
    },
    clear: async () => {
      await runFilesRequest('readwrite', (store) => store.clear());
    },
  },
};
