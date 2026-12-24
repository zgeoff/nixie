import { expect, test } from 'bun:test';
import type { ModelMessage } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { FakeFile } from '../test-utils/build-fake-files.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

async function setupTest(options: GardenOptions = {}) {
  const garden = await startGarden(options);

  return {
    ...garden,
    picture: (letter: string): FakeFile => ({
      name: `${letter}.png`,
      mediaType: 'image/png',
      bytes: new Uint8Array([letter.codePointAt(0) ?? 0]),
    }),

    // Sends the user's words with a picture of its own for each letter.
    show: (words: string, letters: string) => {
      for (const letter of letters) {
        garden.hooks.files.set(letter, {
          name: `${letter}.png`,
          mediaType: 'image/png',
          bytes: new Uint8Array([letter.codePointAt(0) ?? 0]),
        });
      }

      garden.hooks.attached.set(words, { files: Array.from(letters, (fileID) => ({ fileID })) });

      return garden.say(words);
    },

    // The pictures of a request, each as the letter it was made from.
    readShown: (index: number) =>
      (garden.requests[index]?.messages ?? []).flatMap((message) =>
        'pictures' in message ? (message.pictures ?? []).map((shown) => atob(shown.data)) : [],
      ),
    readTexts: (index: number) =>
      (garden.requests[index]?.messages ?? []).flatMap((message: ModelMessage) =>
        'text' in message ? [message.text] : [],
      ),
  };
}

test('it sends each picture of a message in base64 beside the marker that names it', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'A fern.' });

  await ctx.show('What is this?', 'a');
  await ctx.settle();

  const [message] = ctx.requests[0]?.messages ?? [];
  const marker = expect.stringMatching(/^<dropped-image id="[0-9a-f]{12}-1" n="1"\/>$/u);

  expect(message).toStrictEqual({
    role: 'user',
    text: expect.stringMatching(
      /\nWhat is this\?\n<dropped-image id="[0-9a-f]{12}-1" n="1"\/>\n<\/owner-message>$/u,
    ),
    pictures: [{ marker, mediaType: 'image/png', data: btoa('a') }],
  });
});

test('it starts a turn for a photo with no words', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'A fern.' });

  await ctx.show('', 'a');
  await ctx.settle();

  expect({ shown: ctx.readShown(0), log: await ctx.readLog() }).toStrictEqual({
    shown: ['a'],
    log: ['said: A fern.', 'turn finished'],
  });
});

test('it shows a marker for a damaged picture, and the turn goes on', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'I can not see it.' });
  ctx.hooks.files.set('a', { ...ctx.picture('a'), fails: 'damaged' });
  ctx.hooks.attached.set('Look.', { files: [{ fileID: 'a' }] });

  await ctx.say('Look.');
  await ctx.settle();

  expect({ texts: ctx.readTexts(0), shown: ctx.readShown(0) }).toStrictEqual({
    texts: [expect.stringContaining('n="1" shown="no" reason="damaged"/>')],
    shown: [],
  });
});

test('it never sends the bytes of a recording', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  ctx.hooks.files.set('a', {
    name: 'note.m4a',
    mediaType: 'audio/mp4',
    bytes: new Uint8Array([1]),
    durationMs: 41_000,
  });

  ctx.hooks.attached.set('Listen.', { files: [{ fileID: 'a' }] });

  await ctx.say('Listen.');
  await ctx.settle();

  expect({ texts: ctx.readTexts(0), shown: ctx.readShown(0) }).toStrictEqual({
    texts: [expect.stringContaining('n="1" name="note.m4a" duration="0:41"/>')],
    shown: [],
  });
});

test("it sends a tool result's pictures with the result", async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'photos_look',
        description: 'Looks at a photo.',
        inputSchema: {},
        answer: () => ({
          kind: 'done',
          text: 'Here it is.',
          isError: false,
          sources: [],
          isPrivate: false,
          pictures: [{ fileID: 'a' }],
        }),
      },
    ],
  });

  ctx.hooks.files.set('a', ctx.picture('a'));
  ctx.script({ toolUses: [{ name: 'photos_look', input: {} }] }, { text: 'A fern.' });

  await ctx.say('Show me the photo.');
  await ctx.settle();

  expect(ctx.requests[1]?.messages.at(-1)).toStrictEqual({
    role: 'result',
    toolUseID: 'call-1',
    name: 'photos_look',
    isError: false,
    text: 'Here it is.',
    pictures: [{ mediaType: 'image/png', data: btoa('a') }],
  });
});

test('it leaves out the oldest pictures past the limit, and the same ones after a restart', async () => {
  const ctx = await setupTest({ pictures: { count: 2, bytes: 10_000 } });

  ctx.script({ text: 'One.' }, { text: 'Two.' }, { text: 'Three.' }, { text: 'Four.' });

  await ctx.show('First', 'a');
  await ctx.settle();
  await ctx.show('Second', 'b');
  await ctx.settle();
  await ctx.show('Third', 'c');
  await ctx.settle();
  await ctx.restart();
  await ctx.say('And now?');
  await ctx.settle();

  const sent = ctx.requests[2]?.messages ?? [];

  expect({
    shown: [ctx.readShown(1), ctx.readShown(2), ctx.readShown(3)],
    isSame: Bun.deepEquals(ctx.requests[3]?.messages.slice(0, sent.length), sent),
    notice: ctx.readTexts(2).at(-1),
  }).toStrictEqual({
    shown: [['a', 'b'], ['c'], ['c']],
    isSame: true,
    notice: expect.stringContaining('nixie left out 2 older pictures.'),
  });
});

test('it refuses a message whose pictures alone pass the limit once, and answers the next one', async () => {
  const ctx = await setupTest({ pictures: { count: 2, bytes: 10_000 } });

  ctx.script({ text: 'I see the markers.' });

  await ctx.show('All of these', 'abc');
  await ctx.settle();
  await ctx.say('Well?');
  await ctx.settle();

  expect({
    log: await ctx.readLog(),
    shown: ctx.requests.map((_, index) => ctx.readShown(index)),
    notice: ctx.readTexts(0).at(-1),
  }).toStrictEqual({
    log: [
      'turn failed: A message holds more pictures than one request to this model carries, which is 2 pictures and 10,000 bytes of them, so nixie sent nothing. Send fewer or smaller pictures.',
      'said: I see the markers.',
      'turn finished',
    ],
    shown: [[]],
    notice: expect.stringContaining('nixie left out 3 pictures.'),
  });
});

test("it keeps to the thread's limit when that is smaller than the model's", async () => {
  const ctx = await setupTest({ threadPictures: { count: 1, bytes: 10_000 } });

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.show('First', 'a');
  await ctx.settle();
  await ctx.show('Second', 'b');
  await ctx.settle();

  expect(ctx.readShown(1)).toStrictEqual(['b']);
});

test('it sends a model that sees no pictures the markers alone', async () => {
  const ctx = await setupTest({ pictures: null });

  ctx.script({ text: 'I can not see it.' });

  await ctx.show('Look', 'a');
  await ctx.settle();

  expect({ shown: ctx.readShown(0), texts: ctx.readTexts(0) }).toStrictEqual({
    shown: [],
    texts: [expect.stringContaining('shown="no" reason="this model sees no pictures"/>')],
  });
});

test('it keeps no answer about a picture that was forgotten while the request was out', async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ text: 'A secret fern.' });

  ctx.script({ text: 'It is gone.' });

  await ctx.show('Look', 'a');

  await held.entered;

  ctx.hooks.files.delete('a');
  held.release();

  await ctx.settle();

  expect({ log: await ctx.readLog(), shown: ctx.readShown(1) }).toStrictEqual({
    log: ['said: It is gone.', 'turn finished'],
    shown: [],
  });
});

test("it keeps no answer that could repeat a forgotten file's name", async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ text: 'The orchid plan.' });

  ctx.script({ text: 'It is gone.' });

  ctx.hooks.files.set('plan', {
    name: 'orchid-plan.pdf',
    mediaType: 'application/pdf',
    bytes: new Uint8Array([1]),
  });

  ctx.hooks.attached.set('Read it', { files: [{ fileID: 'plan' }] });

  await ctx.say('Read it');

  await held.entered;

  ctx.hooks.files.delete('plan');
  held.release();

  await ctx.settle();

  expect({
    log: await ctx.readLog(),
    named: ctx.requests.map((request) => JSON.stringify(request.messages).includes('orchid-plan')),
  }).toStrictEqual({ log: ['said: It is gone.', 'turn finished'], named: [true, false] });
});

test('it says how many pictures a request held when the model refuses it', async () => {
  const ctx = await setupTest({ pictures: { count: 5, bytes: 1024 * 1024 } });

  ctx.script({ fail: { error: 'invalid_request', detail: 'image too large' } });

  await ctx.show('Look', 'ab');
  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual([
    'turn failed: nixie could not answer: the model provider refused the request (invalid_request). Write again to retry. The request held 2 pictures, and nixie sends this model at most 5 pictures and 1 MiB of them.',
  ]);
});

test('it wraps what the user pasted in a block', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });
  ctx.hooks.attached.set('Read: moss', { pasted: [{ start: 6, end: 10, source: 'pasted' }] });

  await ctx.say('Read: moss');
  await ctx.settle();

  expect(ctx.readTexts(0)).toStrictEqual([
    expect.stringMatching(/\nRead: <pasted id="(?<id>[0-9a-f]{12})">moss<\/pasted id="\k<id>">\n/u),
  ]);
});

test('it shows the pictures of the open turn alone once the transcript is rebuilt', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'One.' },
    { fail: { error: 'overflow', detail: 'prompt is too long' } },
    { text: 'Two.' },
  );

  await ctx.show('First', 'a');
  await ctx.settle();
  await ctx.show('Second', 'b');
  await ctx.settle();

  expect({
    shown: ctx.readShown(2),
    markers: ctx
      .readTexts(2)
      .join('\n')
      .match(/<dropped-image /gu)?.length,
  }).toStrictEqual({ shown: ['b'], markers: 2 });
});

test('it answers a message whose file no read can open now', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'I can not open it.' });
  ctx.hooks.files.set('a', { ...ctx.picture('a'), isLocked: true });
  ctx.hooks.attached.set('Look.', { files: [{ fileID: 'a' }] });

  await ctx.say('Look.');
  await ctx.settle();

  expect({ texts: ctx.readTexts(0), log: await ctx.readLog() }).toStrictEqual({
    texts: [expect.stringContaining('shown="no" reason="unreadable"/>')],
    log: ['said: I can not open it.', 'turn finished'],
  });
});

test('it keeps no answer that could repeat the forgotten name of a file that no read could open at first', async () => {
  const ctx = await setupTest();

  const plan: FakeFile = {
    name: 'orchid-plan.pdf',
    mediaType: 'application/pdf',
    bytes: new Uint8Array([1]),
  };

  ctx.script({ text: 'I can not open it.' });
  ctx.hooks.files.set('plan', { ...plan, isLocked: true });
  ctx.hooks.attached.set('Read it', { files: [{ fileID: 'plan' }] });

  await ctx.say('Read it');
  await ctx.settle();

  ctx.hooks.files.set('plan', plan);

  const held = ctx.scriptHeld({ text: 'The orchid plan.' });

  ctx.script({ text: 'It is gone.' });

  await ctx.say('And now?');

  await held.entered;

  ctx.hooks.files.delete('plan');
  held.release();

  await ctx.settle();

  const log = await ctx.readLog();

  expect(log.slice(2)).toStrictEqual(['said: It is gone.', 'turn finished']);
});

test('it marks a file that a feature shows in a message and that is no picture', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  ctx.hooks.files.set('plan', {
    name: 'plan.pdf',
    mediaType: 'application/pdf',
    bytes: new Uint8Array([1]),
  });

  ctx.hooks.attached.set('Here it is', { pictures: [{ fileID: 'plan' }] });

  await ctx.say('Here it is');
  await ctx.settle();

  expect(ctx.readTexts(0)).toStrictEqual([
    expect.stringContaining('name="plan.pdf" type="application/pdf" bytes="1"/>'),
  ]);
});

test('it answers with markers when a feature shows more pictures than the limit', async () => {
  const ctx = await setupTest({ pictures: { count: 1, bytes: 10_000 } });

  ctx.script({ text: 'I see the markers.' });
  ctx.hooks.files.set('a', ctx.picture('a'));
  ctx.hooks.files.set('b', ctx.picture('b'));
  ctx.hooks.attached.set('Two beds', { pictures: [{ fileID: 'a' }, { fileID: 'b' }] });

  await ctx.say('Two beds');
  await ctx.settle();

  expect({ shown: ctx.readShown(0), log: await ctx.readLog() }).toStrictEqual({
    shown: [],
    log: ['said: I see the markers.', 'turn finished'],
  });
});

test('it keeps the answer when a file that the request no longer shows is forgotten', async () => {
  const ctx = await setupTest();

  // More words than a summary keeps beside it.
  const words = `Read it, ${'a row of beans, '.repeat(5500)}`;

  ctx.script({ text: 'Noted.' });

  ctx.hooks.files.set('plan', {
    name: 'orchid-plan.pdf',
    mediaType: 'application/pdf',
    bytes: new Uint8Array([1]),
  });

  ctx.hooks.attached.set(words, { files: [{ fileID: 'plan' }] });

  await ctx.say(words);
  await ctx.settle();

  await ctx.appendRecord({
    kind: LOOP_KINDS.compacted,
    clear: { turnID: null, requestID: null, zone: 'Asia/Tokyo' },
    payload: { summary: 'Robin keeps bees.' },
  });

  const held = ctx.scriptHeld({ text: 'It opens at eight.' });

  await ctx.say('When does the market open?');

  await held.entered;

  ctx.hooks.files.delete('plan');
  held.release();

  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual([
    'said: Noted.',
    'turn finished',
    'said: It opens at eight.',
    'turn finished',
  ]);
});

test('it sends no picture beside a marker that says its file could not be read', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'A fern.' }, { text: 'It would not open.' });

  await ctx.show('Look', 'a');
  await ctx.settle();

  ctx.hooks.files.set('a', { ...ctx.picture('a'), isUnnamed: true });

  await ctx.say('And now?');
  await ctx.settle();

  expect({ shown: ctx.readShown(1), texts: ctx.readTexts(1) }).toStrictEqual({
    shown: [],
    texts: expect.arrayContaining([expect.stringContaining('shown="no" reason="unreadable"/>')]),
  });
});

test('it keeps the answer when a forgotten file belongs to a message that its name pushed out', async () => {
  const ctx = await setupTest();

  // The words fit beside a summary, and the file's name takes them past what does.
  const words = `Read it, ${'a row of beans, '.repeat(4980)}`;

  ctx.script({ text: 'Noted.' });

  ctx.hooks.files.set('plan', {
    name: `${'orchid-'.repeat(35)}plan.pdf`,
    mediaType: 'application/pdf',
    bytes: new Uint8Array([1]),
  });

  ctx.hooks.attached.set(words, { files: [{ fileID: 'plan' }] });

  await ctx.say(words);
  await ctx.settle();

  await ctx.appendRecord({
    kind: LOOP_KINDS.compacted,
    clear: { turnID: null, requestID: null, zone: 'Asia/Tokyo' },
    payload: { summary: 'Robin keeps bees.' },
  });

  const held = ctx.scriptHeld({ text: 'It opens at eight.' });

  await ctx.say('When does the market open?');

  await held.entered;

  ctx.hooks.files.delete('plan');
  held.release();

  await ctx.settle();

  const log = await ctx.readLog();

  expect({ log: log.slice(2), sent: ctx.readTexts(1).join('').includes('beans') }).toStrictEqual({
    log: ['said: It opens at eight.', 'turn finished'],
    sent: false,
  });
});
