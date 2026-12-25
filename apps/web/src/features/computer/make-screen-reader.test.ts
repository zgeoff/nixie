import { expect, test } from 'bun:test';
import { readAll } from './test-utils/read-all.ts';

function setupTest() {
  const version = new TextEncoder().encode('RFB 003.008\n');

  const format = [32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0];
  const name = [0, 0, 0, 4, 116, 105, 100, 101];

  // One way in with no password, let in, then a screen of 4 by 2 named "tide".
  const greeting = [...version, 1, 1, 0, 0, 0, 0, 0, 4, 0, 2, ...format, ...name];

  return { version, greeting };
}

test.each([1, 7, 4096])('it answers a handshake that comes %i bytes at a time', (size) => {
  const ctx = setupTest();
  const read = readAll(size, ctx.greeting);

  expect(read).toStrictEqual({
    events: [{ kind: 'size', width: 4, height: 2 }],
    replies: [
      [...ctx.version],
      [1],
      [1],
      [0, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 0, 8, 16, 0, 0, 0],
      [2, 0, 0, 3, 0, 0, 0, 1, 0, 0, 0, 0, 255, 255, 255, 33],
      [3, 0, 0, 0, 0, 0, 0, 4, 0, 2],
    ],
  });
});

test.each([1, 4096])('it reads an update that comes %i bytes at a time', (size) => {
  const ctx = setupTest();

  const update = [
    0, 0, 0, 3, 0, 1, 0, 0, 0, 2, 0, 1, 0, 0, 0, 0, 1, 2, 3, 0, 4, 5, 6, 0, 0, 0, 0, 1, 0, 2, 0, 1,
    0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 8, 0, 6, 255, 255, 255, 33,
  ];

  const read = readAll(size, [...ctx.greeting, ...update]);

  expect({ events: read.events.slice(1), last: read.replies.at(-1) }).toStrictEqual({
    events: [
      {
        kind: 'pixels',
        x: 1,
        y: 0,
        width: 2,
        height: 1,
        pixels: new Uint8Array([1, 2, 3, 0, 4, 5, 6, 0]),
      },
      { kind: 'copy', x: 0, y: 1, width: 2, height: 1, fromX: 1, fromY: 0 },
      { kind: 'size', width: 8, height: 6 },
      { kind: 'drawn' },
    ],
    last: [3, 1, 0, 0, 0, 0, 0, 8, 0, 6],
  });
});

test('it reads text that somebody copied, and passes over a bell', () => {
  const ctx = setupTest();
  const read = readAll(4096, [...ctx.greeting, 2, 3, 0, 0, 0, 0, 0, 0, 2, 104, 233]);

  expect(read.events.slice(1)).toStrictEqual([{ kind: 'copied', text: 'hé' }]);
});

test('it throws on a screen that asks for a password', () => {
  const ctx = setupTest();

  expect(() => readAll(4096, [...ctx.version, 1, 2])).toThrow('asks for a password');
});

test('it throws on a message that no desktop sends', () => {
  const ctx = setupTest();

  expect(() => readAll(4096, [...ctx.greeting, 9])).toThrow('unknown kind');
});
