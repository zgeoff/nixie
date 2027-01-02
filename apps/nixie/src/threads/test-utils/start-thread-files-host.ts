import { files } from '@heynixie/files';
import {
  PNG,
  createOutsideStorage,
  createShed,
  encodeTestPicture,
} from '@heynixie/files/test-utils';
import { createKernelPorts, defineFeature, done, field } from '@heynixie/kernel';
import type { Actor, Scope, SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { buildDesk, buildScript } from '@heynixie/threads/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';

export interface ParcelItem {
  readonly label: string;
  readonly picture?: string;
}

// The threads service with the real files service as its giveFiles. The desk runs the threads home
// and job, the shed paints pictures, and the post delivers parcels and fires a trigger as one
// comes. A rule asks the user before the post hands over what it keeps.
export async function startThreadFilesHost() {
  const kernelPorts = createKernelPorts();
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };

  const filing = files.create({
    storage: createOutsideStorage().storage,
    threadType: 'threads.thread',
    scrubBytes: (bytes) => bytes,
    uploads: [{ types: ['image/png'], maxBytes: 1024 * 1024, maxPerMessage: 2 }],
  });

  const service = threads.create({
    capability: kernelPorts.capability,
    worker: assistant.id,
    isUserMessage: (id) => id === user.id,
    operationsFor: () => ['shed.paint', 'post.came'],
    isKindNamed: () => true,
    wakeLimit: { times: 4 },
    giveFiles: filing.give,
  });

  const desk = buildDesk({ model: buildScript({}) });
  const shed = createShed();
  const post = buildPost();

  const testHost = await startTestHost({
    ports: kernelPorts,
    features: [desk.feature, shed.feature, post.feature],
    services: [filing, service],
    actors: [user, assistant],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.check.kind === 'new' && input.operation === 'post.collect' ? 'ask' : 'allow',
        reason: { text: 'fine', credits: [] },
      }),
    outbox: (wired, notice) => service.outbox(wired, notice),
  });

  const host = testHost.host;

  await testHost.write(desk.feature, async (tx) => {
    await desk.work.open(tx.wired, { id: 'home', cause: [] });
    await desk.work.open(tx.wired, { id: 'job', cause: [], startedBy: 'home' });
  });

  const act = (actor: Actor, cause: readonly SubjectRef[], operation: string, input: unknown) =>
    host
      .capability(
        actor,
        ['shed.paint', 'post.collect', 'files.upload', 'kernel.forget', 'threads.wait'],
        { cause },
      )
      .actByName(operation, input);

  // Fires the post's trigger, in the post's own transaction.
  const fire = (wired: Parameters<typeof post.uses.triggers.fire>[0], key: string, id: string) =>
    post.uses.triggers.fire(wired, 'came', {
      atMs: testHost.clock.now(),
      isMatch: () => true,
      message: { key, value: { picture: id } },
    });

  return {
    // Asks in job to collect the pictures, ends job, and approves the question once it has ended.
    approveLate: async (pictures: readonly string[]) => {
      const cause = [{ type: 'threads.thread', id: 'job' }] as const;

      const asked = await act(assistant, cause, 'post.collect', { pictures });

      invariant(asked.kind === 'asked', `the collection ended ${asked.kind}`);

      await testHost.write(desk.feature, (tx) => desk.work.finish(tx.wired, 'job'));

      const listed = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the questions read ended ${listed.kind}`);

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      const answered = await testHost.capability().act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });

      invariant(answered.kind === 'done', `the approval ended ${answered.kind}`);

      await testHost.runWorker('kernel.due');
    },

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
        mediaType: 'image/png',
        bytes: bytes.length,
      });

      invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

      const fileID = z.object({ file: z.string() }).parse(made.value).file;

      await filing.web.writeUpload(fileID, { name, bytes });

      return fileID;
    },
    sendFrom: (from: string, to: string, key: string, fileIDs: readonly string[]) =>
      testHost.write(desk.feature, (tx) =>
        desk.messages.deliver(tx.wired, to, 'text', {
          key,
          value: { text: key, fileIDs },

          wake: true,
          from: { thread: from },
        }),
      ),
    sendAsUser: (to: string, key: string, fileIDs: readonly string[]) =>
      testHost.write(desk.feature, (tx) =>
        desk.messages.deliver(tx.wired, to, 'text', {
          key,
          value: { text: key, fileIDs },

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

          wake: true,
          from: { thread: 'home' },
        }),
      ),
    sendParcel: (from: string, to: string, items: readonly ParcelItem[]) =>
      host.writePorts((wired) =>
        post.uses.threads.deliver(wired, to, 'parcel', {
          key: 'parcel-1',
          value: { box: { items: [...items] } },

          wake: true,
          from: { thread: from },
        }),
      ),

    // Runs the step of each thread that has news, and returns what home then holds.
    readHomeTranscript: async () => {
      await testHost.runWorker('threads.desk-1');

      return testHost.read(desk.feature, (tx) => desk.readTranscript(tx, 'home'));
    },
    readRecord: async (threadID: string) => {
      const page = await testHost.read(desk.feature, (tx) =>
        desk.work.readRecord(tx.wired, threadID, { limit: 10 }),
      );

      return page.map((message) => message.value);
    },

    // The name of a file as a thread reads it, or null when the file is missing or its record is damaged.
    readName: async (fileID: string) => {
      const info = await filing.readThreadFile.readInfo(fileID);

      return info !== null && 'name' in info ? info.name : null;
    },

    // Each message as the log keeps it, oldest first.
    readStoredMessages: () => testHost.readKindPayloads('threads.delivered'),

    // How many times a file that was already saved was opened to another thread.
    readOpenedCount: async () => {
      const opened = await testHost.readKindPayloads('files.opened');

      return opened.length;
    },
    forgetFile: (id: string) =>
      act(user, [], 'kernel.forget', { subject: { type: 'files.file', id } }),
    forgetMessage: (threadID: string, messageID: string) =>
      testHost.write(desk.feature, (tx) => desk.work.forgetMessage(tx.wired, threadID, messageID)),

    // Has home wait for the post's trigger.
    setWait: () =>
      act(assistant, [{ type: 'threads.thread', id: 'home' }], 'threads.wait', {
        when: { on: 'post.came', match: {} },
      }),
    readWaits: async () => {
      const listed = await testHost.capability().actByName('threads.list-waits', {});

      const wait = z.object({ triggerID: z.string(), broken: z.string().nullable() });

      return z.object({ value: z.array(wait) }).parse(listed).value;
    },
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
        const saved = await post.uses.files.save(wired, staged, {});

        await fire(wired, key, saved.id);

        return saved.id;
      });
    },
  };
}

interface PostScope extends Scope {
  readonly name: 'post';
  readonly tables: object;
  readonly subjects: 'post.parcel';
}

// Offers a trigger, and delivers parcels.
function buildPost() {
  const came = threads.messages.type({ value: z.object({ picture: field.file() }) });
  const item = z.object({ label: z.string(), picture: field.file().exactOptional() });
  const box = z.object({ items: z.array(item) });
  const parcel = threads.messages.type({ value: z.object({ box }) });

  const offers = {
    came: {
      description: 'A parcel comes.',
      match: z.object({}),
      message: came,
    },
  } as const;

  const post = defineFeature<object>()({
    name: 'post',
    subjects: { parcel: { shortIDPrefix: 'pcl', forget: 'plain' } },
    migrations: [],
    uses: {
      files: files.use(),
      threads: threads.messages.use({ came, parcel }),
      triggers: threads.triggers.offer<PostScope, typeof offers>({ offers }),
    },
  });

  const impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const collectInput = z.object({ pictures: z.array(z.string()) });
  const collected = z.object({ pictures: z.array(field.file()) });

  const feature = post.feature({
    operations: {
      'post.collect': post.operation({
        description: 'Collects the kept pictures, and fails when it is given none.',
        input: collectInput,
        output: collected,
        impact: () => impact,
        describe: () => ({ sentence: 'Collect the pictures', fields: [] }),
        apply: (_tx, input) => {
          if (input.pictures.length === 0) {
            throw new Error('the shelf at the harbour is bare');
          }

          return Promise.resolve(done({ pictures: input.pictures }));
        },
      }),
    },
  });

  return { feature, uses: post.uses };
}
