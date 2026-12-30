import { expect, onTestFinished, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { waitFor as waitForBrowser } from '@testing-library/react';
import { waitFor } from '@zgeoff/testing';
import { buildStubDevice } from '../test-utils/build-stub-device.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../test-utils/build-stub-page.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { hideBrowserMethod } from '../test-utils/hide-browser-method.ts';
import { buildMessageSend } from './build-message-send.ts';
import { buildUnsentMessage } from './build-unsent-message.ts';
import { createUnsentSender } from './create-unsent-sender.ts';
import { createUnsentStore } from './create-unsent-store.ts';
import { removeUnsentMessages } from './remove-unsent-messages.ts';

function setupTest() {
  const device = buildStubDevice();
  const timer = buildStubTimer();
  const signedOut: string[] = [];

  const conversation = buildMessageSend('conversation.post', (message) => ({
    text: message.text,
    ...(message.files.length === 0 ? {} : { files: message.files }),
    writtenAtMs: message.writtenAtMs,
  }));

  const response: { gate?: Promise<void> } = {};

  const stub = buildStubNixie({
    'conversation.post': { messageID: 'message-1' },
    'conversation.send': {
      threadID: 'bed-plan',
      messageID: 'message-2',
      wakes: true,
      wakeLimitReached: false,
    },
  });

  // Opens the page in a tab, as a first visit, a reload or a second tab does.
  const openPage = (
    sessionID = 'session-1',
    page = buildStubPage(),
    pageTimer = timer,
    storage = device.buildTab(),
  ) => {
    const sender = createUnsentSender({
      nixie: {
        ...stub.nixie,
        page: page.view,
        storage,
        now: () => 1_800_000_000_000 + timer.now(),
        startTimer: pageTimer.startTimer,
        startLastingTimer: timer.startTimer,
      },
      sessionID,
      sends: [
        {
          ...conversation,
          post: async (...args) => {
            const value = await conversation.post(...args);

            await response.gate;

            return value;
          },
        },
        buildMessageSend('conversation.send', (message) => ({
          threadID: message.about?.id ?? '',
          membershipVersion: Number(message.fields?.['membershipVersion']),
          message: message.text,
        })),
      ],
      onSignedOut: () => {
        signedOut.push(sessionID);
      },
    });

    const close = sender.start();

    onTestFinished(close);

    return {
      ...sender,
      close,
      readStates: () => sender.list().map((entry) => [entry.message.text, entry.state]),
      findID: (text: string) =>
        sender.list().find((entry) => entry.message.text === text)?.message.clientActionID ?? '',
    };
  };

  return {
    response,
    device,
    timer,
    stub,
    signedOut,
    openPage,

    // The words of each post that reached nixie, in order.
    readPosted: () => stub.calls.map((call) => call.input),
    readIDs: () => new Set(stub.calls.map((call) => call.clientActionID)),
  };
}

test('it reuses an upload after the session check fails and the page reloads', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('session.current').reject(new TypeError('Failed to fetch'));

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'Map',
    files: [new File(['path'], 'map.txt')],
  });

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  page.close();
  ctx.stub.release('session.current');

  const reloaded = ctx.openPage();

  reloaded.wake();

  await waitFor(() => {
    expect(reloaded.readStates()).toStrictEqual([['Map', 'sent']]);
  });

  expect({ uploads: ctx.stub.uploads, posts: ctx.readPosted() }).toStrictEqual({
    uploads: ['map.txt'],
    posts: [{ text: 'Map', files: ['file-1'], writtenAtMs: 1_800_000_000_000 }],
  });
});

test('it stops before posting when another tab signs in during an upload', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const gate = ctx.stub.hold('files.upload');

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'Map',
    files: [new File(['path'], 'map.txt')],
  });

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(1);
  });

  ctx.stub.updateSession('session-2');
  gate.resolve();

  await waitFor(() => {
    expect(ctx.signedOut).toStrictEqual(['session-1']);
  });

  expect(ctx.stub.calls).toHaveLength(0);
  expect(ctx.openPage('session-2').readStates()).toStrictEqual([['Map', 'held']]);
});

test('it releases the lock on discard and removes files written afterwards', async () => {
  const ctx = setupTest();
  const storage = ctx.device.buildTab();
  const locked = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  const written = Promise.withResolvers<void>();
  const finishWrite = Promise.withResolvers<void>();

  const page = ctx.openPage('session-1', buildStubPage(), ctx.timer, {
    ...storage,
    runExclusive: (name, work) =>
      storage.runExclusive(name, () => {
        locked.resolve();

        return work();
      }),
    files: {
      ...storage.files,
      write: async (id, given) => {
        await gate.promise;

        await storage.files.write(id, given);

        written.resolve();

        await finishWrite.promise;
      },
    },
  });

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'Map',
    files: [new File(['path'], 'map.txt')],
  });

  const id = page.findID('Map');

  await locked.promise;

  const other = ctx.openPage();

  other.add({ operation: 'conversation.post', about: null, text: 'Route' });
  page.discard(id);

  await waitFor(() => {
    expect(other.readStates()).toStrictEqual([['Route', 'sent']]);
  });

  gate.resolve();

  await written.promise;

  expect(ctx.device.files.has(id)).toBe(true);

  finishWrite.resolve();

  await waitFor(() => {
    expect(ctx.device.files.size).toBe(0);
  });

  expect(ctx.readPosted()).toStrictEqual([{ text: 'Route', writtenAtMs: 1_800_000_000_000 }]);
  expect(ctx.stub.uploads).toStrictEqual([]);
});

test('it checks an approval immediately during a retry delay', async () => {
  const ctx = setupTest();
  const store = createUnsentStore(ctx.device.buildTab());

  const message = buildUnsentMessage(
    { operation: 'conversation.post', about: null, text: 'Map' },
    [],
    {
      sessionID: 'session-1',
      writtenAtMs: 1_800_000_000_000,
      clientActionID: 'press-1',
      zone: 'UTC',
    },
  );

  store.put({
    ...message,
    refusal: { kind: 'asked', reason: 'Waiting for approval' },
    failures: 1,
    retryAtMs: 1_800_000_002_000,
  });

  const page = ctx.openPage();

  ctx.stub.settlePress(message.clientActionID, {
    kind: 'done',
    actionID: 'action-1',
    value: { messageID: 'message-1' },
  });

  page.lookAtAsked();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Map', 'sent']]);
  });

  expect(ctx.stub.calls).toHaveLength(0);
});

test('it clears failed approval retries when the lookup returns no result', async () => {
  const ctx = setupTest();
  const store = createUnsentStore(ctx.device.buildTab());

  const message = buildUnsentMessage(
    { operation: 'conversation.post', about: null, text: 'Map' },
    [],
    {
      sessionID: 'session-1',
      writtenAtMs: 1_800_000_000_000,
      clientActionID: 'press-1',
      zone: 'UTC',
    },
  );

  const refusal = { kind: 'asked', reason: 'Waiting for approval' } as const;

  store.put({ ...message, refusal, failures: 3, retryAtMs: 1_800_000_000_000 });

  const page = ctx.openPage();

  await waitFor(() => {
    expect(store.list()).toStrictEqual([{ ...message, refusal }]);
  });

  expect(page.readStates()).toStrictEqual([['Map', 'asked']]);
  expect(ctx.stub.calls).toHaveLength(0);
});

test('it retries a lost approval lookup without posting again', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', {
    kind: 'asked',
    actionID: 'action-1',
    questionID: 'question-1',
    shortID: 'q1',
  });

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'asked']]);
  });

  ctx.stub.settlePress(page.findID('Water the ferns.'), {
    kind: 'done',
    actionID: 'action-1',
    value: { messageID: 'message-1' },
  });

  ctx.stub.hold('operations.find').reject(new TypeError('Failed to fetch'));
  page.lookAtAsked();

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  ctx.stub.release('operations.find');
  ctx.timer.advance(2000);

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  expect(ctx.stub.calls).toHaveLength(1);
});

test('it drops the sent copy when a forget may have reached it', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  page.add({ operation: 'conversation.post', about: null, text: 'Check the seedlings.' });

  await waitFor(() => {
    expect(page.list()[0]?.state).toBe('sent');
  });

  page.lookAgain();

  expect(page.list()).toStrictEqual([]);
});

test('it keeps only the newest 20 sent copies', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const texts = Array.from({ length: 21 }, (_, index) => `Bed ${String(index)}`);

  for (const text of texts) {
    page.add({ operation: 'conversation.post', about: null, text });
  }

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual(texts.slice(1).map((text) => [text, 'sent']));
  });
});

test('it stores the message when the page locks during the file write', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const store = createUnsentStore(ctx.device.buildTab());

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'Check the seedlings.',
    files: [new File(['beds'], 'garden.txt')],
  });

  page.close();

  await waitFor(() => {
    expect(store.list().map((message) => message.text)).toStrictEqual(['Check the seedlings.']);
  });
});

test('it leaves no message when sign-out clears the files before their write answers', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const storage = ctx.device.buildTab();

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'Check the seedlings.',
    files: [new File(['beds'], 'garden.txt')],
  });

  page.close();

  await removeUnsentMessages(storage, 'session-1');

  expect(createUnsentStore(storage).list()).toStrictEqual([]);
});

test('it posts once a message whose answer was lost, after a reload', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.loseAnswer('conversation.post');
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'waiting']]);
    expect(ctx.stub.calls).toHaveLength(1);
  });

  page.close();

  const reloaded = ctx.openPage();

  ctx.timer.advance(2000);

  await waitFor(() => {
    expect(reloaded.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  expect({ posts: ctx.stub.calls.length, finds: ctx.stub.finds.length }).toStrictEqual({
    posts: 1,
    finds: 1,
  });
});

test('it posts once a message that two tabs hold', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('conversation.post');
  const first = ctx.openPage();
  const second = ctx.openPage();

  first.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(second.readStates()).toStrictEqual([['Water the ferns.', 'waiting']]);
  });

  gate.resolve();

  await waitFor(() => {
    expect([first.readStates(), second.readStates()]).toStrictEqual([
      [['Water the ferns.', 'sent']],
      [['Water the ferns.', 'sent']],
    ]);
  });

  expect(ctx.readPosted()).toHaveLength(1);
});

test('it keeps when you wrote an unsent message across a reload', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.list()[0]?.message.retryAtMs).toBe(1_800_000_002_000);
  });

  page.close();
  ctx.stub.release('conversation.post');
  ctx.openPage();
  ctx.timer.advance(60_000);

  await waitFor(() => {
    expect(ctx.readPosted().at(-1)).toStrictEqual({
      text: 'Water the ferns.',
      writtenAtMs: 1_800_000_000_000,
    });
  });
});

test('it holds a message over 2 minutes old after a reload until you send it, under its first ID', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  page.close();
  ctx.stub.release('conversation.post');
  ctx.timer.advance(120_001);

  const reloaded = ctx.openPage();

  await waitFor(() => {
    expect(reloaded.readStates()).toStrictEqual([['Water the ferns.', 'held']]);
  });

  reloaded.send(reloaded.findID('Water the ferns.'));

  await waitFor(() => {
    expect(reloaded.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  expect(ctx.readIDs()).toHaveProperty('size', 1);
});

test('it holds a message that passed 2 minutes old while its send waited, instead of retrying it', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(1);
  });

  // the browser slept past the retry
  ctx.timer.advance(120_001);

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'held']]);
  });

  expect(ctx.stub.calls).toHaveLength(1);
});

test('it retries a send nixie did not answer after growing pauses, and sends it once nixie answers', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  // the timer that ends a request runs until its answer comes, so wait for each failure
  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  const first = await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(2);
  });

  const second = await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(3);
  });

  ctx.stub.release('conversation.post');

  const third = await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  expect({ pauses: [first, second, third], names: ctx.readIDs().size }).toStrictEqual({
    pauses: [2000, 4000, 8000],
    names: 1,
  });
});

test('it retries a waiting send at once when the page wakes', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(1);
  });

  ctx.stub.release('conversation.post');
  page.wake();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });
});

test('it leaves a message nixie refused for you with the reason, and sends it under a new ID', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', {
    kind: 'denied',
    actionID: 'action-1',
    reason: { text: 'quiet hours', credits: [] },
  });

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.list()[0]?.message.refusal).toStrictEqual({
      kind: 'refused',
      reason: 'A rule refuses this: quiet hours.',
    });
  });

  ctx.stub.updateValue('conversation.post', { messageID: 'message-1' });
  page.send(page.findID('Water the ferns.'));

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  expect(ctx.readIDs()).toHaveProperty('size', 2);
});

test('it sends the next message about the same thing while a refused one waits for you', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'refused']]);
  });

  ctx.stub.updateValue('conversation.post', { messageID: 'message-1' });
  page.add({ operation: 'conversation.post', about: null, text: 'And the moss.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([
      ['Water the ferns.', 'refused'],
      ['And the moss.', 'sent'],
    ]);
  });
});

test('it never sends again a message that nixie may have posted', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', { kind: 'stopped', hasBegun: true });
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'maybe-sent']]);
  });

  page.send(page.findID('Water the ferns.'));

  expect(ctx.stub.calls).toHaveLength(1);
});

test('it keeps an unreadable result as maybe sent on this page alone when the update fails', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the record of this action is unreadable',
  });

  page.add({ operation: 'conversation.post', about: null, text: 'Check the pond.' });

  ctx.device.refuses.texts = true;

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Check the pond.', 'maybe-sent']]);
  });

  const id = page.findID('Check the pond.');

  page.send(id);

  expect({
    id: page.findID('Check the pond.'),
    isStored: page.list()[0]?.isStored,
    other: ctx.openPage().readStates(),
    posts: ctx.stub.calls.length,
  }).toStrictEqual({ id, isStored: false, other: [], posts: 1 });
});

test('it posts a message to the same thread and audience version after a reload', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.send').reject(new TypeError('Failed to fetch'));

  page.add({
    operation: 'conversation.send',
    about: { type: 'conversation.thread', id: 'bed-plan' },
    fields: { membershipVersion: 3 },
    text: 'Plant the beans first.',
  });

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  page.close();
  ctx.stub.release('conversation.send');
  ctx.openPage();
  ctx.timer.advance(2000);

  await waitFor(() => {
    expect(ctx.stub.calls.at(-1)).toStrictEqual({
      operation: 'conversation.send',
      input: { threadID: 'bed-plan', membershipVersion: 3, message: 'Plant the beans first.' },
      clientActionID: expect.any(String),
    });
  });
});

test('it sends a message about one thing while another about a second thing gets no answer', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.post');
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  page.add({
    operation: 'conversation.send',
    about: { type: 'conversation.thread', id: 'bed-plan' },
    fields: { membershipVersion: 3 },
    text: 'Plant the beans first.',
  });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([
      ['Water the ferns.', 'sending'],
      ['Plant the beans first.', 'sent'],
    ]);
  });
});

test('it never sends a message that another tab discarded while its send waited', async () => {
  const ctx = setupTest();
  const first = ctx.openPage();
  const second = ctx.openPage();

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));
  first.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(second.list()[0]?.message.failures).toBe(1);
  });

  ctx.stub.release('conversation.post');
  second.discard(second.findID('Water the ferns.'));
  ctx.timer.advance(2000);

  await waitFor(() => {
    expect([first.readStates(), second.readStates()]).toStrictEqual([[], []]);
  });

  expect(ctx.stub.calls).toHaveLength(1);
});

test('it keeps the files of an unsent message across a reload, and sends them with it', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('files.upload').reject(new TypeError('Failed to fetch'));

  hideBrowserMethod(Promise, 'withResolvers');

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'What is this?',
    files: [new File(['a leaf'], 'leaf.png', { type: 'image/png' })],
  });

  await waitForBrowser(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  page.close();
  ctx.stub.release('files.upload');
  ctx.openPage();
  ctx.timer.advance(2000);

  await waitForBrowser(() => {
    expect({ posted: ctx.readPosted(), uploads: ctx.stub.uploads }).toStrictEqual({
      posted: [{ text: 'What is this?', files: ['file-1'], writtenAtMs: 1_800_000_000_000 }],
      uploads: ['leaf.png'],
    });
  });

  await waitForBrowser(() => {
    expect(ctx.device.files.size).toBe(0);
  });
});

test('it sends a stored message with files before one you send while its files load', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const upload = ctx.stub.hold('files.upload');

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'What is this?',
    files: [new File(['a leaf'], 'leaf.png', { type: 'image/png' })],
  });

  page.add({ operation: 'conversation.post', about: null, text: 'And how do I water it?' });
  upload.resolve();

  await waitFor(() => {
    expect(ctx.readPosted()).toMatchObject([
      { text: 'What is this?' },
      { text: 'And how do I water it?' },
    ]);
  });
});

test('it reuses the upload of a message whose post got no answer', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'What is this?',
    files: [new File(['a leaf'], 'leaf.png', { type: 'image/png' })],
  });

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  ctx.stub.release('conversation.post');
  page.wake();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['What is this?', 'sent']]);
  });

  expect(ctx.stub.uploads).toStrictEqual(['leaf.png']);
});

test('it uploads once more under a new ID when nixie no longer has a file, then leaves it to you', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-file', fileID: 'file-1' },
    sentence: 'nixie has no such file.',
  });

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'What is this?',
    files: [new File(['a leaf'], 'leaf.png', { type: 'image/png' })],
  });

  await waitFor(() => {
    expect(page.list()[0]).toMatchObject({
      state: 'refused',
      message: { refusal: { reason: 'nixie has no such file.' } },
    });
  });

  expect({ uploads: ctx.stub.uploads, names: ctx.readIDs().size }).toStrictEqual({
    uploads: ['leaf.png', 'leaf.png'],
    names: 2,
  });
});

test('it keeps a stored message unsent when its files do not read back after a reload', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('files.upload').reject(new TypeError('Failed to fetch'));

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'What is this?',
    files: [new File(['a leaf'], 'leaf.png', { type: 'image/png' })],
  });

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  page.close();
  ctx.device.files.clear();

  const reloaded = ctx.openPage();

  ctx.timer.advance(2000);

  await waitFor(() => {
    expect(reloaded.readStates()).toStrictEqual([['What is this?', 'files-missing']]);
  });

  expect(ctx.stub.calls).toHaveLength(0);
});

test('it holds a message of another session, asks nothing about its old ID, and sends it under a new one', async () => {
  const ctx = setupTest();
  const page = ctx.openPage('session-1');

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  page.close();
  ctx.stub.release('conversation.post');
  ctx.stub.updateSession('session-2');

  const later = ctx.openPage('session-2');
  const held = later.readStates();
  const oldID = later.findID('Water the ferns.');

  later.send(oldID);

  await waitFor(() => {
    expect(later.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  expect({
    held,
    names: ctx.readIDs().size,
    asksAboutOld: ctx.stub.finds.includes(oldID),
  }).toStrictEqual({
    held: [['Water the ferns.', 'held']],
    names: 2,
    asksAboutOld: false,
  });
});

test('it keeps a message when nixie ends the session on its send', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.post').reject(new ORPCError('UNAUTHORIZED'));
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.signedOut).toStrictEqual(['session-1']);
  });

  expect(ctx.device.texts.size).toBe(1);
});

test('it still sends a message the browser won’t store, and says that a reload loses it', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const gate = ctx.stub.hold('conversation.post');

  ctx.device.refuses.texts = true;

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'Water the ferns.',
    files: [new File(['soil'], 'notes.txt', { type: 'text/plain' })],
  });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  expect(ctx.device.files.size).toBe(0);
  expect(page.list()).toMatchObject([{ isStored: false }]);

  gate.resolve();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });
});

test('it drops a pending message from every tab and browser storage after its posting action is forgotten', async () => {
  const ctx = setupTest();
  const first = ctx.openPage();

  ctx.stub.loseAnswer('conversation.post');

  ctx.stub.updateResult('conversation.post', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the record of this action was forgotten',
  });

  first.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(first.list()[0]?.message.failures).toBe(1);
  });

  const second = ctx.openPage();

  first.lookAgain();
  first.wake();

  await waitFor(() => {
    expect([first.readStates(), second.readStates()]).toStrictEqual([[], []]);
  });

  expect({ posts: ctx.stub.calls.length, stored: ctx.device.texts.size }).toStrictEqual({
    posts: 1,
    stored: 0,
  });
});

test('it says that the feature is gone for a message no module sends any more', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  page.add({ operation: 'garden.write', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'refused']]);
  });
});

test('it sends nothing again from an old tab once another tab signed in anew', async () => {
  const ctx = setupTest();
  const old = ctx.openPage('session-1');

  ctx.stub.loseAnswer('conversation.post');
  old.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(old.list()[0]?.message.failures).toBe(1);
  });

  ctx.stub.updateSession('session-2');
  old.wake();

  await waitFor(() => {
    expect(ctx.signedOut).toStrictEqual(['session-1']);
  });

  const later = ctx.openPage('session-2');

  expect({ posts: ctx.stub.calls.length, left: later.readStates() }).toStrictEqual({
    posts: 1,
    left: [['Water the ferns.', 'held']],
  });
});

test('it posts once a refused message that you press Send on in two tabs', async () => {
  const ctx = setupTest();
  const first = ctx.openPage();
  const second = ctx.openPage();

  ctx.stub.updateResult('conversation.post', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  first.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect([first.readStates(), second.readStates()]).toStrictEqual([
      [['Water the ferns.', 'refused']],
      [['Water the ferns.', 'refused']],
    ]);
  });

  ctx.stub.updateValue('conversation.post', { messageID: 'message-1' });

  const id = first.findID('Water the ferns.');
  const stored = [...ctx.device.texts];

  first.send(id);

  // the second tab read the message before the first changed it
  for (const [key, text] of stored) {
    ctx.device.texts.set(key, text);
  }

  second.send(id);

  await waitFor(() => {
    expect([first.readStates(), second.readStates()]).toStrictEqual([
      [['Water the ferns.', 'sent']],
      [['Water the ferns.', 'sent']],
    ]);
  });

  expect(ctx.readIDs()).toHaveProperty('size', 2);
});

test('it never brings back a message discarded in another tab while its post was answered no-file', async () => {
  const ctx = setupTest();
  const first = ctx.openPage();
  const second = ctx.openPage();
  const gate = ctx.stub.hold('conversation.post');

  ctx.stub.updateResult('conversation.post', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-file', fileID: 'file-1' },
    sentence: 'nixie has no such file.',
  });

  first.add({
    operation: 'conversation.post',
    about: null,
    text: 'What is this?',
    files: [new File(['a leaf'], 'leaf.png', { type: 'image/png' })],
  });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
    expect(second.readStates()).toHaveLength(1);
  });

  second.discard(second.findID('What is this?'));
  gate.resolve();

  await waitFor(() => {
    expect(first.readStates()).toStrictEqual([]);
  });

  expect(ctx.stub.calls).toHaveLength(1);
});

test('it uploads the files again when you send a message whose file nixie refused twice', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-file', fileID: 'file-1' },
    sentence: 'nixie has no such file.',
  });

  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'What is this?',
    files: [new File(['a leaf'], 'leaf.png', { type: 'image/png' })],
  });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['What is this?', 'refused']]);
  });

  ctx.stub.updateValue('conversation.post', { messageID: 'message-1' });
  page.send(page.findID('What is this?'));

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['What is this?', 'sent']]);
  });

  expect(ctx.readPosted().at(-1)).toMatchObject({ files: ['file-3'] });
});

test('it drops a message that waited for your approval once nixie posted it', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', {
    kind: 'asked',
    actionID: 'action-1',
    questionID: 'question-1',
    shortID: 'q1',
  });

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'asked']]);
  });

  ctx.stub.settlePress(page.findID('Water the ferns.'), {
    kind: 'done',
    actionID: 'action-1',
    value: { messageID: 'message-1' },
  });

  page.lookAtAsked();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  expect(ctx.stub.calls).toHaveLength(1);
});

test('it drops a possibly sent message after its posting action is forgotten', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', { kind: 'stopped', hasBegun: true });
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'maybe-sent']]);
  });

  ctx.stub.settlePress(page.findID('Water the ferns.'), {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the record of this action was forgotten',
  });

  page.lookAgain();

  await waitFor(() => {
    expect(ctx.device.texts.size).toBe(0);
  });
});

test('it says that a message waits, and not that nixie has none, while its lost answer ages', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.loseAnswer('conversation.post');
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  ctx.stub.hold('operations.find').reject(new TypeError('Failed to fetch'));
  ctx.timer.advance(120_001);

  await waitFor(() => {
    expect(page.list()[0]).toMatchObject({ state: 'waiting', message: { failures: 2 } });
  });

  ctx.stub.release('operations.find');
  page.wake();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  expect(ctx.stub.calls).toHaveLength(1);
});

test('it ends the other tabs of a session that signed out, and leaves none of their messages', async () => {
  const ctx = setupTest();
  const other = ctx.openPage();

  ctx.stub.hold('conversation.post');
  other.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await removeUnsentMessages(ctx.device.buildTab(), 'session-1');

  await waitFor(() => {
    expect(ctx.signedOut).toStrictEqual(['session-1']);
  });

  expect([...ctx.device.texts.keys()]).toStrictEqual(['nixie.unsent.signed-out']);
});

test('it sends nothing again when another tab signs in anew while nixie is asked', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.loseAnswer('conversation.post');
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  const gate = ctx.stub.hold('operations.find');

  page.wake();

  await waitFor(() => {
    expect(ctx.stub.finds).toHaveLength(1);
  });

  ctx.stub.updateSession('session-2');
  gate.resolve();

  await waitFor(() => {
    expect(ctx.signedOut).toStrictEqual(['session-1']);
  });

  expect(ctx.stub.calls).toHaveLength(1);
});

test('it asks again about a message when its approval comes while nixie is asked', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', {
    kind: 'asked',
    actionID: 'action-1',
    questionID: 'question-1',
    shortID: 'q1',
  });

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'asked']]);
  });

  const gate = ctx.stub.hold('operations.find');

  page.lookAtAsked();

  await waitFor(() => {
    expect(ctx.stub.finds).toHaveLength(1);
  });

  ctx.stub.settlePress(page.findID('Water the ferns.'), {
    kind: 'done',
    actionID: 'action-1',
    value: { messageID: 'message-1' },
  });

  page.lookAtAsked();
  gate.resolve();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });
});

test('it keeps what a new sign-in wrote when an old tab hears of the sign-out late', async () => {
  const ctx = setupTest();
  const old = ctx.openPage();

  ctx.stub.hold('conversation.post');
  old.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  ctx.device.texts.set(
    'nixie.unsent.message.press-new',
    JSON.stringify({
      clientActionID: 'press-new',
      operation: 'conversation.post',
      text: 'Sow the peas.',
      sessionID: 'session-2',
      writtenAtMs: 1_800_000_000_000,
    }),
  );

  ctx.device.buildTab().write('nixie.unsent.signed-out', 'session-1');

  await waitFor(() => {
    expect(ctx.signedOut).toStrictEqual(['session-1']);
  });

  expect([...ctx.device.texts.keys()]).toStrictEqual([
    'nixie.unsent.message.press-new',
    'nixie.unsent.signed-out',
  ]);
});

test('it settles on a stored message that no module sends any more, after a reload and a reconnect', async () => {
  const ctx = setupTest();

  ctx.device.texts.set(
    'nixie.unsent.message.press-1',
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'garden.write',
      text: 'Water the ferns.',
      sessionID: 'session-1',
      writtenAtMs: 1_800_000_000_000,
    }),
  );

  const page = ctx.openPage();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'refused']]);
  });

  page.lookAgain();

  // a second message about the same thing still goes out, so the round ended
  page.add({ operation: 'conversation.post', about: null, text: 'And the moss.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([
      ['Water the ferns.', 'refused'],
      ['And the moss.', 'sent'],
    ]);
  });
});

test('it posts nothing on its own once a message grew old while nixie was out of reach', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  page.close();
  ctx.timer.advance(120_001);
  ctx.stub.hold('operations.find').reject(new TypeError('Failed to fetch'));

  const reloaded = ctx.openPage();

  await waitFor(() => {
    expect(reloaded.list()[0]).toMatchObject({ state: 'waiting', message: { failures: 2 } });
  });

  const before = ctx.stub.calls.length;

  ctx.stub.release('operations.find');
  ctx.stub.release('conversation.post');
  reloaded.wake();

  await waitFor(() => {
    expect(reloaded.readStates()).toStrictEqual([['Water the ferns.', 'held']]);
  });

  const whileHeld = ctx.stub.calls.length;

  reloaded.send(reloaded.findID('Water the ferns.'));

  await waitFor(() => {
    expect(reloaded.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  expect({ before, whileHeld, after: ctx.stub.calls.length }).toStrictEqual({
    before: 1,
    whileHeld: 1,
    after: 2,
  });
});

test('it tries again when nixie stopped before it began to post, or while it was asked', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.updateResult('conversation.post', { kind: 'stopped', hasBegun: false });
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.list()[0]).toMatchObject({ state: 'waiting', message: { failures: 1 } });
  });

  // the stub keeps the stop under the ID, so the next lookup answers it too
  page.wake();

  await waitFor(() => {
    expect(page.list()[0]).toMatchObject({ state: 'waiting', message: { failures: 2 } });
  });

  ctx.stub.settlePress(page.findID('Water the ferns.'), {
    kind: 'done',
    actionID: 'action-1',
    value: { messageID: 'message-1' },
  });

  page.wake();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });
});

test('it keeps showing a message you wrote once another tab posted it, and what nixie answered', async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<void>();
  const lockName = 'nixie.unsent/session-1/conversation';

  // the other tab gets the lock first, as one of several open tabs often does
  const other = ctx.device.buildTab();

  const posting = other.runExclusive(lockName, async () => {
    await gate.promise;

    const store = createUnsentStore(other);

    for (const message of store.list()) {
      store.settle(message.clientActionID, {
        value: { messageID: 'message-9' },
        isEarlier: false,
      });
    }
  });

  const page = ctx.openPage();

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });
  gate.resolve();

  await posting;

  await waitFor(() => {
    expect(page.list()).toMatchObject([
      { state: 'sent', value: { messageID: 'message-9' }, isEarlier: false },
    ]);
  });

  expect(ctx.stub.calls).toHaveLength(0);
});

test('it keeps no copy of what another tab posted on a page off screen', async () => {
  const ctx = setupTest();
  const hidden = ctx.openPage('session-1', buildStubPage(false));
  const first = ctx.openPage();

  first.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect([first.readStates(), hidden.readStates()]).toStrictEqual([
      [['Water the ferns.', 'sent']],
      [],
    ]);
  });
});

test('it leaves nothing in the browser when the answer to a post comes after a sign-out', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const gate = ctx.stub.hold('conversation.post');

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  await removeUnsentMessages(ctx.device.buildTab(), 'session-1');

  gate.resolve();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([]);
  });

  expect([...ctx.device.texts.keys()]).toStrictEqual(['nixie.unsent.signed-out']);
});

test('it never shows a message again that you discarded in another tab while it was posted', async () => {
  const ctx = setupTest();
  const first = ctx.openPage();
  const second = ctx.openPage();
  const gate = ctx.stub.hold('conversation.post');

  first.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
    expect(second.readStates()).toHaveLength(1);
  });

  second.discard(second.findID('Water the ferns.'));
  gate.resolve();

  // the next message goes out only once the first one's answer is in
  first.add({ operation: 'conversation.post', about: null, text: 'And the moss.' });

  await waitFor(() => {
    expect([first.readStates(), second.readStates()]).toStrictEqual([
      [['And the moss.', 'sent']],
      [['And the moss.', 'sent']],
    ]);
  });
});

test.each([
  { subject: 'message', messageID: 'message-2', finds: 0 },
  { subject: 'action', messageID: null, finds: 1 },
])(
  'it keeps a successful post current when a different $subject was forgotten during the send',
  async (row) => {
    const ctx = setupTest();
    const page = ctx.openPage();
    const gate = Promise.withResolvers<void>();

    ctx.response.gate = gate.promise;

    page.add({ operation: 'conversation.post', about: null, text: 'Plant mint.' });

    await waitFor(() => {
      expect(ctx.stub.calls).toHaveLength(1);
    });

    page.lookAgain(row.messageID);
    gate.resolve();

    await waitFor(() => {
      expect(page.list()[0]?.state).toBe('sent');
    });

    expect({ earlier: page.list()[0]?.isEarlier, finds: ctx.stub.finds.length }).toStrictEqual({
      earlier: false,
      finds: row.finds,
    });
  },
);

test('it discards a forgotten message even when the post still returns its ID', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const gate = Promise.withResolvers<void>();

  ctx.response.gate = gate.promise;

  page.add({ operation: 'conversation.post', about: null, text: 'Plant mint.' });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  page.lookAgain('message-1');
  gate.resolve();

  await waitFor(() => {
    expect(page.list()[0]?.state).not.toBe('sending');
  });

  expect({ shown: page.readStates(), stored: ctx.device.texts.size }).toStrictEqual({
    shown: [],
    stored: 0,
  });
});

test.each([null, undefined])(
  'it checks a forgotten posting action before accepting a late answer with message ID %s',
  async (messageID) => {
    const ctx = setupTest();
    const page = ctx.openPage();
    const gate = Promise.withResolvers<void>();

    ctx.response.gate = gate.promise;

    page.add({ operation: 'conversation.post', about: null, text: 'Plant mint.' });

    await waitFor(() => {
      expect(ctx.stub.calls).toHaveLength(1);
    });

    const id = page.findID('Plant mint.');

    ctx.stub.settlePress(id, {
      kind: 'failed',
      actionID: 'action-1',
      reason: 'the record of this action was forgotten',
    });

    page.lookAgain(messageID);
    gate.resolve();

    await waitFor(() => {
      expect(page.list().some((entry) => entry.state !== 'sent')).toBeFalse();
    });

    expect({
      shown: page.readStates(),
      finds: ctx.stub.finds,
      stored: ctx.device.texts.size,
    }).toStrictEqual({ shown: [], finds: [id], stored: 0 });
  },
);

test('it ignores a late receipt once the posting action is known to be forgotten', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.loseAnswer('conversation.post');
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  const gate = ctx.stub.hold('operations.find');

  page.wake();

  await waitFor(() => {
    expect(ctx.stub.finds).toHaveLength(1);
  });

  ctx.stub.settlePress(page.findID('Water the ferns.'), {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the record of this action was forgotten',
  });

  page.lookAgain();
  gate.resolve();

  await waitFor(() => {
    expect({ shown: page.readStates(), stored: ctx.device.texts.size }).toStrictEqual({
      shown: [],
      stored: 0,
    });
  });
});

test('it stores no answer after a sign-out for a message the browser would not store', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const gate = ctx.stub.hold('conversation.post');

  ctx.device.refuses.texts = true;

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  ctx.device.refuses.texts = false;

  // this tab hears nothing of its own sign-out
  ctx.device.texts.set('nixie.unsent.signed-out', 'session-1');
  gate.resolve();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([]);
  });

  expect([...ctx.device.texts.keys()]).toStrictEqual(['nixie.unsent.signed-out']);
});

test('it tries again when a post stays open with no answer', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();

  ctx.stub.hold('conversation.post');
  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  // nixie answers every request from now on, and only the first stays open
  ctx.stub.release('conversation.post');

  await waitFor(
    () => {
      ctx.timer.advance(60_000);

      expect(page.readStates()).not.toStrictEqual([['Water the ferns.', 'sending']]);
    },
    { timeoutMs: 2000 },
  );
});

test('it posts once when the first post arrives before the retry looks, and its late answer changes nothing', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const gate = ctx.stub.hold('conversation.post');

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  ctx.timer.advance(60_000);

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'waiting']]);
  });

  // nixie posted it meanwhile, and the page hears of it from the look alone
  ctx.stub.settlePress(page.findID('Water the ferns.'), {
    kind: 'done',
    actionID: 'action-1',
    value: { messageID: 'message-1' },
  });

  ctx.timer.advance(2000);

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  ctx.stub.release('conversation.post');
  gate.resolve();

  // sent after the late answer, so the page heard that one first
  page.add({ operation: 'conversation.post', about: null, text: 'And the moss.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([
      ['Water the ferns.', 'sent'],
      ['And the moss.', 'sent'],
    ]);
  });

  expect({ posts: ctx.stub.calls.length, finds: ctx.stub.finds.length }).toStrictEqual({
    posts: 2,
    finds: 1,
  });
});

test('it posts again under the same ID when the first post arrives after the retry looked', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const gate = ctx.stub.hold('conversation.post');

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  ctx.stub.release('conversation.post');
  ctx.timer.advance(60_000);

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'waiting']]);
  });

  ctx.timer.advance(2000);

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  const names = ctx.readIDs().size;

  gate.resolve();

  // sent after the late answer, so the page heard that one first
  page.add({ operation: 'conversation.post', about: null, text: 'And the moss.' });

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([
      ['Water the ferns.', 'sent'],
      ['And the moss.', 'sent'],
    ]);
  });

  expect({ names, posts: ctx.stub.calls.length, finds: ctx.stub.finds.length }).toStrictEqual({
    names: 1,
    posts: 3,
    finds: 1,
  });
});

test('it still waits for the answer to a post just before a minute', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const gate = ctx.stub.hold('conversation.post');

  page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  ctx.timer.advance(59_999);
  gate.resolve();

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
  });

  expect(ctx.stub.calls).toHaveLength(1);
});

test.each(['operations.find', 'session.current'] as const)(
  'it asks again when %s stays open with no answer',
  async (request) => {
    const ctx = setupTest();
    const page = ctx.openPage();

    ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));
    ctx.stub.hold(request);
    page.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

    await waitFor(() => {
      expect(page.list()[0]?.message.failures).toBe(1);
    });

    ctx.stub.release('conversation.post');
    ctx.timer.advance(2000);

    await waitFor(() => {
      expect(ctx.stub.finds).toHaveLength(1);
    });

    ctx.stub.release(request);

    // the look has a request or two, and each has its own minute
    await waitFor(() => {
      expect(ctx.timer.countPending()).toBe(1);
    });

    ctx.timer.advance(60_000);

    await waitFor(() => {
      expect(page.list()[0]?.message.failures).toBe(2);
    });

    ctx.timer.advance(4000);

    await waitFor(() => {
      expect(page.readStates()).toStrictEqual([['Water the ferns.', 'sent']]);
    });

    expect(ctx.readIDs()).toHaveProperty('size', 1);
  },
);

test('it gives a big upload longer than a minute, then uploads again, and ignores the late answer', async () => {
  const ctx = setupTest();
  const page = ctx.openPage();
  const gate = ctx.stub.hold('files.upload');

  // 6.4 MB, which gets 160 seconds
  page.add({
    operation: 'conversation.post',
    about: null,
    text: 'What is this?',
    files: [new File([new Uint8Array(6_400_000)], 'leaf.png', { type: 'image/png' })],
  });

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(1);
  });

  // chosen, so it goes on by itself once it is over 2 minutes old
  page.send(page.findID('What is this?'));
  ctx.timer.advance(159_999);

  const pendingBefore = ctx.timer.countPending();

  ctx.stub.release('files.upload');
  ctx.timer.advance(1);

  await waitFor(() => {
    expect(page.list()[0]?.message.failures).toBe(1);
  });

  ctx.timer.advance(2000);

  await waitFor(() => {
    expect(page.readStates()).toStrictEqual([['What is this?', 'sent']]);
  });

  gate.resolve();

  await waitFor(() => {
    expect(ctx.stub.uploads).toHaveLength(2);
  });

  expect({ pendingBefore, states: page.readStates(), posted: ctx.readPosted() }).toStrictEqual({
    pendingBefore: 1,
    states: [['What is this?', 'sent']],
    posted: [{ text: 'What is this?', files: ['file-1'], writtenAtMs: 1_800_000_000_000 }],
  });
});

test('it releases the send lock after a minute even when the posting page has gone', async () => {
  const ctx = setupTest();
  const first = ctx.openPage('session-1', buildStubPage(), buildStubTimer());
  const second = ctx.openPage();

  ctx.stub.hold('conversation.post');
  first.add({ operation: 'conversation.post', about: null, text: 'Check the seedlings.' });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  first.close();
  second.discard(first.findID('Check the seedlings.'));
  second.add({ operation: 'conversation.post', about: null, text: 'Check the bulbs.' });
  ctx.stub.release('conversation.post');
  ctx.timer.advance(60_000);

  await waitFor(() => {
    expect(ctx.readPosted().at(-1)).toMatchObject({ text: 'Check the bulbs.' });
  });
});

test('it lets another tab send a later message once a post of this one stayed open for a minute', async () => {
  const ctx = setupTest();
  const first = ctx.openPage();
  const second = ctx.openPage();

  ctx.stub.hold('conversation.post');
  first.add({ operation: 'conversation.post', about: null, text: 'Water the ferns.' });

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  second.add({ operation: 'conversation.post', about: null, text: 'And the moss.' });
  first.discard(first.findID('Water the ferns.'));
  ctx.stub.release('conversation.post');
  ctx.timer.advance(60_000);

  await waitFor(() => {
    expect(ctx.readPosted().at(-1)).toMatchObject({ text: 'And the moss.' });
  });
});
