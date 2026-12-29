import { defineFeature } from '@heynixie/kernel';
import type { WiredPort } from '@heynixie/kernel';
import type { Guest } from '@heynixie/sandbox';
import { createPersistentUse } from '../create-persistent-use.ts';
import type { OpenSandbox } from '../types.ts';

export interface StudioOptions {
  readonly image: string;
  readonly at?: (moment: 'carried') => Promise<void>;

  // How long the desktop stays awake once closed. Left out, it sleeps at once.
  readonly idleMs?: number;
}

// A feature with one persistent desktop that carries its files over. It keeps the desktop open from
// its first use for as long as its host runs.
export function createStudio(options: StudioOptions) {
  const desktop = createPersistentUse({
    name: 'desktop',
    image: options.image,
    limits: { vcpus: 2, memoryMiB: 1536, diskMiB: 24_576 },
    ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
    carryOver: async (from, to) => {
      await carryFiles(from, to);

      await options.at?.('carried');
    },
  });

  const kit = defineFeature<object>()({
    name: 'studio',
    subjects: {},
    migrations: [],
    uses: { desktop },
  });

  const held: { box: Promise<OpenSandbox> | null } = { box: null };

  const readBox = async (): Promise<OpenSandbox> => {
    held.box ??= desktop.open('main');

    try {
      return await held.box;
    } catch (error) {
      held.box = null;
      throw error;
    }
  };

  const remove: WiredPort<[], void> = kit.port((tx) => desktop.remove(tx.wired, 'main'));

  return {
    feature: kit.feature({ operations: {} }),
    desktop,
    remove,
    write: async (path: string, text: string): Promise<void> => {
      const box = await readBox();

      await box.copyIn([{ path, content: new TextEncoder().encode(text) }]);
    },
    read: async (path: string): Promise<string> => {
      const box = await readBox();
      const [file] = await box.copyOut([path]);

      return new TextDecoder().decode(file?.content);
    },
    readIsNew: async (): Promise<boolean> => {
      const box = await readBox();

      return box.isNew;
    },

    // Closes the desktop that the calls above hold, so it can sleep.
    close: async (): Promise<void> => {
      const box = await held.box;

      held.box = null;

      await box?.close();
    },
  };
}

async function carryFiles(from: Guest, to: Guest): Promise<void> {
  const paths = await listStudioFiles(from);
  const files = await from.copyOut(paths);

  await to.copyIn(files);

  const carried = await listStudioFiles(to);

  if (paths.some((path) => !carried.includes(path))) {
    throw new Error('the new disk lacks a file of the old one');
  }
}

async function listStudioFiles(guest: Guest): Promise<string[]> {
  const result = await guest.exec({ argv: ['list-studio-files'] });

  const paths = new TextDecoder().decode(result.stdout.bytes);

  return paths === '' ? [] : paths.split('\0');
}
