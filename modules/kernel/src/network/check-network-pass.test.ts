import { expect, test } from 'bun:test';
import { checkNetworkPass } from './check-network-pass.ts';
import { createNetworkPass } from './create-network-pass.ts';

function setupTest() {
  const work = new AbortController();

  const opened = createNetworkPass(
    [
      { origin: 'https://shop.example', within: null },
      { origin: 'http://lamp.example', within: '192.168.1.0/24' },
    ],
    work.signal,
  );

  return { work, opened };
}

test('it gives the range of the place a request goes to', () => {
  const ctx = setupTest();

  expect(checkNetworkPass(ctx.opened.pass, 'http://lamp.example/on')).toStrictEqual({
    within: ['192.168.1.0/24'],
    signal: ctx.work.signal,
    noteHeard: expect.any(Function),
    takeBack: expect.any(Function),
  });
});

test.each([
  ['the socket of a site it names', 'wss://shop.example/live'],
  ['the usual port, written out', 'https://SHOP.example:443/'],
])('it lets through %s', (_name, url) => {
  const ctx = setupTest();

  expect(checkNetworkPass(ctx.opened.pass, url)).toStrictEqual({
    within: [null],
    signal: ctx.work.signal,
    noteHeard: expect.any(Function),
    takeBack: expect.any(Function),
  });
});

test.each([
  ['a site it does not name', 'https://other.example/', 'https://other.example'],
  ['a name with a dot at its end', 'https://shop.example./', 'a malformed address'],
  ['a sign-in in the URL', 'https://robin:pw@shop.example/', 'a malformed address'],
  ['another scheme', 'file:///etc/hosts', 'a malformed address'],
  ['no URL', 'shop.example', 'a malformed address'],
])('it refuses %s, and names no more of the URL than its origin', (_name, url, place) => {
  const ctx = setupTest();

  expect(() => checkNetworkPass(ctx.opened.pass, url)).toThrow(
    expect.objectContaining({ name: 'PlaceRefusedError', place, canClear: false }),
  );
});

test('it refuses a copy of a pass', () => {
  const ctx = setupTest();

  expect(() => checkNetworkPass({ ...ctx.opened.pass }, 'https://shop.example/')).toThrow(
    expect.objectContaining({ place: 'https://shop.example' }),
  );
});

test('it refuses a pass whose work has ended', () => {
  const ctx = setupTest();

  ctx.work.abort();

  expect(() => checkNetworkPass(ctx.opened.pass, 'https://shop.example/')).toThrow(
    expect.objectContaining({ place: 'https://shop.example' }),
  );
});

test('it counts a request as one that left until it is taken back', () => {
  const ctx = setupTest();
  const first = checkNetworkPass(ctx.opened.pass, 'https://shop.example/');
  const second = checkNetworkPass(ctx.opened.pass, 'https://shop.example/');

  // Taken back twice, one request still takes back no other.
  first.takeBack();
  first.takeBack();

  const whileOneIsOut = ctx.opened.hasLeft();

  second.takeBack();

  expect({ whileOneIsOut, after: ctx.opened.hasLeft() }).toStrictEqual({
    whileOneIsOut: true,
    after: false,
  });
});

test('it gives each range of a site that the work names more than once', () => {
  const ctx = setupTest();

  ctx.opened.allow({ origin: 'http://lamp.example', within: '10.0.0.0/8' });

  expect(checkNetworkPass(ctx.opened.pass, 'http://lamp.example/')).toStrictEqual({
    within: ['192.168.1.0/24', '10.0.0.0/8'],
    signal: ctx.work.signal,
    noteHeard: expect.any(Function),
    takeBack: expect.any(Function),
  });
});
