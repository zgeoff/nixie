import { files } from '@heynixie/files';
import {
  PNG,
  createOutsideStorage,
  createShed,
  encodeTestPicture,
} from '@heynixie/files/test-utils';
import { defineFeature, field } from '@heynixie/kernel';
import type { Actor, Scope, SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import type { BrokenWait } from '@heynixie/threads';
import { buildDesk, buildScript } from '@heynixie/threads/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';

export interface ParcelItem {
  readonly label: string;
  readonly picture?: string;
}

// The threads service with the real files service as its giveFiles. The desk runs the threads home
// and job, the shed paints pictures, and the post delivers parcels, fires a trigger as one comes,
// and waits for it.
export async function startThreadFilesHost() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const broken: BrokenWait[] = [];

  const filing = files.create({
    storage: createOutsideStorage().storage,
    userID: user.id,
    threadType: 'threads.thread',
    uploads: [{ types: ['image/png'], maxBytes: 1024 * 1024, maxPerMessage: 2 }],
  });

  const service = threads.create({
    actorID: assistant.id,
    userID: user.id,
    operationsFor: () => ['shed.paint', 'post.came'],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
    giveFiles: filing.giveMarked,
  });

  const desk = buildDesk({ model: buildScript({}) });
  const shed = createShed();
  const post = buildPost(broken);

  const testHost = await startTestHost({
    features: [desk.feature, shed.feature, post.feature({ operations: {} })],
    services: [filing, service],
    actors: [user, assistant],
    outbox: (wired, notice) => service.outbox(wired, notice),
  });

  const host = testHost.host;

  await testHost.write(desk.feature, async (tx) => {
    await desk.work.open(tx.wired, { id: 'home', name: 'home', cause: [] });
    await desk.work.open(tx.wired, { id: 'job', name: 'job', cause: [], startedBy: 'home' });
  });

  const act = (actor: Actor, cause: readonly SubjectRef[], operation: string, input: unknown) =>
    host
      .capability(actor, ['shed.paint', 'files.upload', 'kernel.forget'], { cause })
      .actByName(operation, input);

  // Fires the post's trigger, in the post's own transaction.
  const fire = (wired: Parameters<typeof post.uses.triggers.fire>[0], key: string, id: string) =>
    post.uses.triggers.fire(wired, 'came', {
      atMs: testHost.clock.now(),
      isMatch: () => true,
      message: { key, value: { picture: id }, copies: [] },
    });

  return {
    broken,

    // Paints a picture in a thread, and returns its file ID.
    paint: async (threadID: string) => {
      const painted = await act(
        assistant,
        [{ type: 'threads.thread', id: threadID }],
        'shed.paint',
        { subject: 'beans' },
      );

      invariant(painted.kind === 'done', `painting ended ${JSON.stringify(painted)}`);

      return z.object({ picture: z.string() }).parse(painted.value).picture;
    },

    // Uploads a picture as the user, and returns its file ID.
    upload: async (name: string) => {
      const bytes = await encodeTestPicture({ width: 4, height: 3 }, 'png');

      const made = await act(user, [], 'files.upload', {
        name,
        mediaType: 'image/png',
        bytes: bytes.length,
      });

      invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

      const fileID = z.object({ file: z.string() }).parse(made.value).file;

      await filing.web.writeUpload(fileID, bytes);

      return fileID;
    },
    sendFrom: (from: string, to: string, key: string, fileIDs: readonly string[]) =>
      testHost.write(desk.feature, (tx) =>
        desk.messages.deliver(tx.wired, to, 'text', {
          key,
          value: { text: key, fileIDs },
          copies: [],
          wake: true,
          from: { thread: from },
        }),
      ),
    sendAsUser: (to: string, key: string, fileIDs: readonly string[]) =>
      testHost.write(desk.feature, (tx) =>
        desk.messages.deliver(tx.wired, to, 'text', {
          key,
          value: { text: key, fileIDs },
          copies: [],
          wake: true,
          from: { action: { id: 'action-1', actor: user, cause: [] } },
        }),
      ),

    // Sends words from home with the optional list of files left out.
    sendWords: (to: string, words: string) =>
      testHost.write(desk.feature, (tx) =>
        desk.messages.deliver(tx.wired, to, 'text', {
          key: words,
          value: { text: words },
          copies: [],
          wake: true,
          from: { thread: 'home' },
        }),
      ),
    sendParcel: (from: string, to: string, items: readonly ParcelItem[]) =>
      host.writePorts((wired) =>
        post.uses.threads.deliver(wired, to, 'parcel', {
          key: 'parcel-1',
          value: { box: { items: [...items] } },
          copies: [],
          wake: true,
          from: { thread: from },
        }),
      ),
    readRecord: async (threadID: string) => {
      const page = await testHost.read(desk.feature, (tx) =>
        desk.work.readRecord(tx.wired, threadID, { limit: 10 }),
      );

      return page.map((message) => message.value);
    },

    // The name of a file as a thread reads it, or null when the thread may not open it.
    readName: async (threadID: string, fileID: string) => {
      const info = await filing.readThreadFile.readInfo(threadID, fileID);

      return info?.name ?? null;
    },

    // How many times a file that was already saved was opened to another thread.
    readOpenedCount: async () => {
      const opened = await testHost.readKindPayloads('files.opened');

      return opened.length;
    },
    forgetFile: (id: string) =>
      act(user, [], 'kernel.forget', { subject: { type: 'files.file', id } }),
    forgetMessage: (threadID: string, messageID: string) =>
      testHost.write(desk.feature, (tx) => desk.work.forgetMessage(tx.wired, threadID, messageID)),
    setWait: () =>
      host.writePorts((wired) =>
        post.uses.waits.set(wired, {
          key: 'shelf',
          when: { on: 'post.came', match: {} },
          cause: [],
        }),
      ),
    readWait: () => host.readPorts((wired) => post.uses.waits.read(wired, 'shelf')),
    fire: (key: string, picture: string) =>
      host.writePorts(async (wired) => {
        await fire(wired, key, picture);

        return 'committed';
      }),

    // Saves a picture as the post and fires with it in one commit, as mail would.
    fireSaved: async (key: string) => {
      const staged = await post.uses.files.stage({
        name: 'stamp.png',
        mediaType: 'image/png',
        bytes: PNG,
      });

      return host.writePorts(async (wired) => {
        const saved = await post.uses.files.save(wired, staged, { copies: [] });

        await fire(wired, key, saved.id);

        return saved.id;
      });
    },
    readThread: (threadID: string) =>
      host.readPorts((wired) => desk.messages.readThread(wired, threadID)),
  };
}

interface PostScope extends Scope {
  readonly name: 'post';
  readonly tables: object;
  readonly subjects: 'post.parcel';
}

// Offers a trigger, waits for it, and opens a thread of its own for each firing.
function buildPost(broken: BrokenWait[]) {
  const came = threads.messages.type({ value: z.object({ picture: field.file() }) });
  const item = z.object({ label: z.string(), picture: field.file().exactOptional() });
  const box = z.object({ items: z.array(item) });
  const parcel = threads.messages.type({ value: z.object({ box }) });

  const offers = {
    came: {
      description: 'A parcel comes.',
      match: z.object({}),
      whileRunning: 'count',
      message: came,
    },
  } as const;

  const post = defineFeature<object>()({
    name: 'post',
    subjects: { parcel: { shortIDPrefix: 'pcl' } },
    migrations: [],
    uses: {
      files: files.use(),
      threads: threads.messages.use({ came, parcel }),
      triggers: threads.triggers.offer<PostScope, typeof offers>({ offers }),
      work: threads.runners.use<PostScope>({ slots: 1, runStep: () => Promise.resolve() }),
      waits: threads.triggers.use<PostScope>({
        onFired: async (tx, fired) => {
          const threadID = `post/${fired.key}`;

          await post.uses.work.open(tx.wired, { id: threadID, name: threadID, cause: [] });

          return threadID;
        },
        onWaitBroken: (_tx, one) => {
          broken.push(one);

          return Promise.resolve();
        },
      }),
    },
  });

  return post;
}
