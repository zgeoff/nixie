import { expect, test } from 'bun:test';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

async function setupTest(options: GardenOptions = {}) {
  const garden = await startGarden({ pictures: { count: 2, bytes: 10_000 }, ...options });

  return {
    ...garden,
    show: (words: string, letters: string, wake: boolean | { atMs: number } = true) => {
      for (const letter of letters) {
        garden.hooks.files.set(letter, {
          name: `${letter}.png`,
          mediaType: 'image/png',
          bytes: new Uint8Array([letter.codePointAt(0) ?? 0]),
        });
      }

      garden.hooks.attached.set(words, { files: Array.from(letters, (fileID) => ({ fileID })) });

      return garden.say(words, wake);
    },
    readShown: () =>
      garden.requests.map((request) =>
        request.messages.flatMap((message) =>
          'pictures' in message ? (message.pictures ?? []).map((shown) => atob(shown.data)) : [],
        ),
      ),
  };
}

test("it takes unread messages up to the model's picture limit, and leaves the rest for the next turn", async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Two of them.' }, { text: 'And the third.' });

  await ctx.show('First', 'a', false);
  await ctx.show('Second', 'b', false);
  await ctx.show('Third', 'c');
  await ctx.settle();

  expect({ shown: ctx.readShown(), log: await ctx.readLog() }).toStrictEqual({
    shown: [['a', 'b'], ['c']],
    log: ['said: Two of them.', 'turn finished', 'said: And the third.', 'turn finished'],
  });
});

test("it opens the next turn with a message whose pictures don't fit beside the open turn's", async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] });

  ctx.script({ text: 'Dug.' }, { text: 'Ferns.' });

  await ctx.show('Dig here', 'ab');

  await held.entered;

  await ctx.show('And this?', 'c');

  held.release();

  await ctx.settle();

  expect({ shown: ctx.readShown(), log: await ctx.readLog() }).toStrictEqual({
    shown: [['a', 'b'], ['a', 'b'], ['c']],
    log: ['said: Dug.', 'turn finished', 'said: Ferns.', 'turn finished'],
  });
});

test('it tries a waiting turn again at once for a message past the limit, which then opens the next turn', async () => {
  const ctx = await setupTest();

  ctx.script(
    { fail: { error: 'overloaded', detail: 'busy' } },
    { text: 'Ferns, both.' },
    { text: 'Moss.' },
  );

  await ctx.show('Look', 'ab');
  await ctx.settle();
  await ctx.show('And this?', 'c');
  await ctx.settle();

  expect({ shown: ctx.readShown(), log: await ctx.readLog() }).toStrictEqual({
    shown: [['a', 'b'], ['a', 'b'], ['c']],
    log: ['said: Ferns, both.', 'turn finished', 'said: Moss.', 'turn finished'],
  });
});

test('it opens the next turn with the message that is due now, and leaves one that wakes the thread later for its time', async () => {
  const ctx = await setupTest();

  ctx.script(
    { fail: { error: 'overloaded', detail: 'busy' } },
    { text: 'Ferns.' },
    { text: 'Moss.' },
  );

  await ctx.show('Look', 'ab');
  await ctx.settle();
  await ctx.show('Tomorrow', 'c', { atMs: ctx.clock.now() + 86_400_000 });
  await ctx.show('And now?', 'd');
  await ctx.settle();

  expect(ctx.readShown()).toStrictEqual([['a', 'b'], ['a', 'b'], ['d']]);
});

test('it waits for a refused model with the message that woke the thread still unread, and then reads it', async () => {
  const ctx = await setupTest({ pictures: { count: 1, bytes: 10_000 } });

  ctx.script({ text: 'A fern.' }, { text: 'Moss.' });

  ctx.model.provider = 'greenhouse';
  ctx.model.isAllowed = false;

  await ctx.show('Look', 'a', false);
  await ctx.show('And this?', 'b');
  await ctx.settle();

  ctx.model.isAllowed = true;

  ctx.clock.advance(3_600_000);

  await ctx.settle();

  expect({ shown: ctx.readShown(), log: await ctx.readLog() }).toStrictEqual({
    shown: [['a'], ['b']],
    log: ['said: A fern.', 'turn finished', 'said: Moss.', 'turn finished'],
  });
});

test('it goes on to a message that wakes nobody when its pictures had no room beside those of the one that woke the thread', async () => {
  const ctx = await setupTest({ pictures: { count: 1, bytes: 10_000 } });

  ctx.script({ text: 'A fern.' }, { text: 'Moss.' });

  await ctx.show('Look', 'a');
  await ctx.show('And this', 'b', false);
  await ctx.settle();

  expect(ctx.readShown()).toStrictEqual([['a'], ['b']]);
});

test("it opens the next turn with a message that wakes nobody when its pictures don't fit the open turn", async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] });

  ctx.script({ text: 'Dug.' }, { text: 'Ferns.' });

  await ctx.show('Dig here', 'ab');

  await held.entered;

  await ctx.show('And this', 'c', false);

  held.release();

  await ctx.settle();

  expect(ctx.readShown()).toStrictEqual([['a', 'b'], ['a', 'b'], ['c']]);
});

test('it opens the next turn with a message that wakes nobody behind pictures that are for later', async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] });

  ctx.script({ text: 'Dug.' }, { text: 'Ferns.' });

  await ctx.show('Dig here', 'ab');

  await held.entered;

  await ctx.show('Tomorrow', 'c', { atMs: 86_400_000 });
  await ctx.say('By the way.', false);

  held.release();

  await ctx.settle();

  expect(ctx.readShown()).toStrictEqual([['a', 'b'], ['a', 'b'], ['c']]);
});

test('it opens the next turn after a crash too with a message that wakes nobody and whose pictures had no room', async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] });
  const last = ctx.scriptHeld({ text: 'Dug.' });

  ctx.script({ text: 'Ferns.' });

  await ctx.show('Dig here', 'ab');

  await held.entered;

  await ctx.show('And this', 'c', false);

  held.release();

  await last.entered;

  // The next read of what waits comes once the turn has ended.
  ctx.hooks.reading = () => {
    delete ctx.hooks.reading;

    return ctx.crash();
  };

  last.release();

  await ctx.settle();
  await ctx.waitForStart();
  await ctx.settle();

  expect(ctx.readShown()).toStrictEqual([['a', 'b'], ['a', 'b'], ['c']]);
});
