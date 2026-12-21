import { existsSync } from 'node:fs';
import { EVENTS_OWNER, openLocalKeyRing } from '@heynixie/events';
import { createFolderStorage, createStoreStorage, files } from '@heynixie/files';
import type { FileStorage } from '@heynixie/files';
import { createShed } from '@heynixie/files/test-utils';
import { buildSubjectsService, startInstalledHost } from '@heynixie/kernel/test-utils';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { openNodeFolder } from '../open-node-folder.ts';

type StorageKind = 'store' | 'folder';

export interface FilesHostPlan {
  readonly dataPath: string;

  // The folder storage's folder, which the store storage leaves alone.
  readonly bytesPath: string;
  readonly storage: StorageKind;

  // Runs at each named moment, so a test can hold the process there for a kill.
  readonly at: (moment: string) => Promise<void>;
}

// One key for every process a test starts, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 3);

// The kernel, a feature that paints pictures, and the files service on a SQLite file, as a
// distribution starts them, with the bytes in the store or in a folder. The worker loops run, so
// the clean-up's first round runs as the host starts.
export async function startFilesHost(plan: FilesHostPlan) {
  const isNew = !existsSync(plan.dataPath);

  const opened = await openSqliteStore(plan.dataPath, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const store = opened.store;
  const inner = openStorage(plan, store);

  const storage: FileStorage = {
    isInStore: inner.isInStore,
    read: (id) => inner.read(id),
    write: async (id, sealed) => {
      await plan.at('before-put');
      await inner.write(id, sealed);
      await plan.at('after-put');
    },
    remove: async (id) => {
      await plan.at('before-remove');
      await inner.remove(id);
      await plan.at('after-remove');
    },
  };

  const shed = createShed({ at: plan.at });

  // The user is someone other than the owner, who acts here as an assistant in a thread does.
  const service = files.create({
    storage,
    userID: 'the-user',
    threadType: 'desk.thread',
    uploads: [],
  });

  const started = await startInstalledHost(store, {
    isNew,
    keyRing: openLocalKeyRing(ROOT_KEY),
    clock: systemClock,
    ids: {
      uuid: () => crypto.randomUUID(),
      bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
    },
    roles: { owner: 'Owner' },
    features: [shed.feature],
    services: [service, buildSubjectsService('desk', ['thread'])],
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const host = started.host;
  const owner = host.actors.get('owner');

  invariant(owner !== undefined, 'the host has no owner actor');

  const home = host.capability(owner, ['shed.paint'], {
    cause: [{ type: 'desk.thread', id: 'home' }],
  });

  return {
    host,
    store,
    paint: () => home.actUnchecked('shed.paint', { subject: 'beans' }),
    forgetPainted: async () => {
      const sitting = await readFirstSitting(store);

      return host.writePorts((wired) => shed.forget(wired, sitting));
    },
    readBytes: (fileID: string) => service.readThreadFile.readBytes('home', fileID),
  };
}

function openStorage(plan: FilesHostPlan, store: Store): FileStorage {
  return plan.storage === 'folder'
    ? createFolderStorage(openNodeFolder(plan.bytesPath))
    : createStoreStorage(store);
}

// The sitting the first picture was painted at, whose forget takes the picture with it.
async function readFirstSitting(store: Store): Promise<string> {
  const row = await store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('subject_id')
      .where('kind', '=', 'shed.sat')
      .executeTakeFirstOrThrow(),
  );

  return row.subject_id;
}
