import { expect, test } from 'bun:test';
import { parseFrameMessage } from './parse-frame-message.ts';

test.each([
  [{ nixie: true, type: 'ready' }],
  [{ nixie: true, type: 'touch' }],
  [{ nixie: true, type: 'status', inputKey: 'key-1', handlers: ['onMessage'] }],
  [{ nixie: true, type: 'data', id: 3, url: 'https://tides.example/a' }],
  [{ nixie: true, type: 'error', message: 'no pond' }],
  [{ nixie: true, type: 'event', name: 'refresh', data: { day: 'today' }, wake: true }],
])('it reads %j', (message) => {
  expect(parseFrameMessage(message)).toMatchObject({ kind: 'message', message });
});

test.each([[null], ['ready'], [{ type: 'ready' }], [{ nixie: true, type: 'close' }]])(
  'it ignores %j, which the wrapper never sends',
  (message) => {
    expect(parseFrameMessage(message)).toStrictEqual({ kind: 'ignored' });
  },
);

test.each([[''], ['a'.repeat(65)]])('it refuses an event named %j', (name) => {
  expect(parseFrameMessage({ nixie: true, type: 'event', name, wake: false })).toStrictEqual({
    kind: 'refused',
    reason: 'nixie.send needs a name of 1 to 64 characters and JSON data',
  });
});

test('it takes 2 KiB of data as its JSON, and refuses more', () => {
  const event = { nixie: true, type: 'event', name: 'refresh', wake: false };

  expect([
    parseFrameMessage({ ...event, data: 'a'.repeat(2046) }).kind,
    parseFrameMessage({ ...event, data: 'é'.repeat(1024) }),
  ]).toStrictEqual(['message', { kind: 'refused', reason: 'nixie.send data is over 2 KiB' }]);
});
