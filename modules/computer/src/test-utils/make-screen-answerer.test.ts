import { expect, test } from 'bun:test';
import { makeScreenAnswerer } from './make-screen-answerer.ts';

function setupTest() {
  const answerer = makeScreenAnswerer({ width: 2, height: 1, colour: [10, 200, 30] });

  return {
    answerer,

    // Says what a page says before it asks for a picture.
    shakeHands: () =>
      [new TextEncoder().encode('RFB 003.008\n'), new Uint8Array([1]), new Uint8Array([1])].map(
        (message) => answerer.answer(message),
      ),
  };
}

test('it takes each step of the greeting once the page took the one before', () => {
  const ctx = setupTest();
  const answers = ctx.shakeHands();

  expect({ greeting: ctx.answerer.greeting, answers }).toStrictEqual({
    greeting: new TextEncoder().encode('RFB 003.008\n'),
    answers: [
      new Uint8Array([1, 1]),
      new Uint8Array([0, 0, 0, 0]),
      new Uint8Array([
        0, 2, 0, 1, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0, 0, 0, 0, 0,
      ]),
    ],
  });
});

test('it gives the whole picture to a page that asks for all of it', () => {
  const ctx = setupTest();

  ctx.shakeHands();

  const picture = ctx.answerer.answer(new Uint8Array([3, 0, 0, 0, 0, 0, 0, 2, 0, 1]));

  expect(picture).toStrictEqual(
    new Uint8Array([
      0, 0, 0, 1, 0, 0, 0, 0, 0, 2, 0, 1, 0, 0, 0, 0, 10, 200, 30, 0, 10, 200, 30, 0,
    ]),
  );
});

test('it says nothing to a page that asks for what changed', () => {
  const ctx = setupTest();

  ctx.shakeHands();

  const change = ctx.answerer.answer(new Uint8Array([3, 1, 0, 0, 0, 0, 0, 2, 0, 1]));

  expect(change).toBeNull();
});
