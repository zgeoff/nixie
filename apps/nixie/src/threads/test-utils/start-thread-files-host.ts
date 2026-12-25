import { files } from '@heynixie/files';
import {
  PNG,
  createOutsideStorage,
  createShed,
  encodeTestPicture,
} from '@heynixie/files/test-utils';
import { defineFeature, done, field } from '@heynixie/kernel';
import type { ActionID, ActionResult, Actor, Scope, SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import type { BrokenWait } from '@heynixie/threads';
import { buildDesk, buildScript } from '@heynixie/threads/test-utils';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';

export interface ParcelItem {
  readonly label: string;
  readonly picture?: string;
}

// The threads service with the real files service as its giveFiles. The desk runs the threads home
// and job, the shed paints pictures, and the post delivers parcels, fires a trigger as one comes,
// and waits for it. A rule asks the user before the post hands over what it keeps.
export async function startThreadFilesHost() {
  const user: Actor = { id: 'user', label: 'User' };
  const assistant: Actor = { id: 'assistant', label: 'Assistant' };
  const broken: BrokenWait[] = [];

  const filing = files.create({
    storage: createOutsideStorage().storage,
    userID: user.id,
    threadType: 'threads.thread',
    scrubBytes: (bytes) => bytes,
    uploads: [{ types: ['image/png'], maxBytes: 1024 * 1024, maxPerMessage: 2 }],
  });

  const service = threads.create({
    actorID: assistant.id,
    userID: user.id,
    operationsFor: () => ['shed.paint', 'post.came'],
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: 'home' },
    giveFiles: filing.give,
  });

  const desk = buildDesk({ model: buildScript({}) });
  const shed = createShed();
  const post = buildPost(broken);

  const testHost = await startTestHost({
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
      .capability(actor, ['shed.paint', 'post.collect', 'files.upload', 'kernel.forget'], { cause })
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

    // Asks in job to collect the pictures, ends job, and approves the question once it has ended.
    approveLate: async (pictures: readonly string[], isPrivate: boolean) => {
      const cause = [{ type: 'threads.thread', id: 'job' }] as const;

      const asked = await act(assistant, cause, 'post.collect', { pictures, isPrivate });

      invariant(asked.kind === 'asked', `the collection ended ${asked.kind}`);

      await testHost.write(desk.feature, (tx) =>
        desk.work.finish(tx.wired, 'job', { leave: 'ended' }),
      );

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

    // Tells job how an action of its own ended, as the kernel does.
    tellLate: (result: ActionResult) =>
      host.writePorts((wired) =>
        service.outbox(wired, {
          actionID: toTagged<ActionID>('action-1'),
          operation: 'post.collect',
          once: null,
          cause: [{ type: 'threads.thread', id: 'job' }],
          result,
        }),
      ),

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

    // The name of a file as a thread reads it, or null when the thread may not open it.
    readName: async (threadID: string, fileID: string) => {
      const info = await filing.readThreadFile.readInfo(threadID, fileID);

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
    subjects: { parcel: { shortIDPrefix: 'pcl', forget: 'plain' } },
    migrations: [],
    uses: {
      files: files.use(),
      threads: threads.messages.use({ came, parcel }),
      triggers: threads.triggers.offer<PostScope, typeof offers>({ offers }),
      work: threads.runners.use<PostScope>({ slots: 1, runStep: () => Promise.resolve() }),
      waits: threads.triggers.use<PostScope>({
        onFired: async (tx, fired) => {
          const threadID = `post/${fired.key}`;

          await post.uses.work.open(tx.wired, { id: threadID, cause: [] });

          return threadID;
        },
        onWaitBroken: (_tx, one) => {
          broken.push(one);

          return Promise.resolve();
        },
      }),
    },
  });

  const impact = { changesData: true, undoable: true, destinations: [], widensAccess: false };
  const collectInput = z.object({ pictures: z.array(z.string()), isPrivate: z.boolean() });
  const collected = z.object({ pictures: z.array(field.file()) });

  const feature = post.feature({
    operations: {
      'post.collect': post.operation({
        description: 'Collects the kept pictures, and fails when it is given none.',
        input: collectInput,
        output: collected,
        impact: () => impact,
        describe: () => ({ sentence: 'Collect the pictures', fields: [] }),
        isPrivate: (input) => input.isPrivate,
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
