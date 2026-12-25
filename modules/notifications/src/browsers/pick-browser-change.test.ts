import { expect, test } from 'bun:test';
import { pickBrowserChange } from './pick-browser-change.ts';

function setupTest() {
  const registration = {
    endpoint: 'https://push.example.org/fern',
    origin: 'https://push.example.org',
    p256dh: 'fern-key',
    auth: 'fern-secret',
  };

  return {
    registration,
    asked: { sessionID: 'phone', registration },
    kept: { browserID: 'browser-1', sessionID: 'phone', registration },
  };
}

test('it keeps the browser of a session that sends its registration again', () => {
  const ctx = setupTest();

  expect(pickBrowserChange([ctx.kept], ctx.asked)).toStrictEqual({
    kind: 'same',
    browserID: 'browser-1',
  });
});

test('it says so when no browser is on yet', () => {
  const ctx = setupTest();

  expect(pickBrowserChange([], ctx.asked)).toStrictEqual({
    kind: 'new',
    replaces: [],
    isFirst: true,
  });
});

test('it replaces the other browser of the session and the one with the same endpoint, and no more', () => {
  const ctx = setupTest();

  const change = pickBrowserChange(
    [
      {
        ...ctx.kept,
        registration: { ...ctx.registration, endpoint: 'https://push.example.org/ivy' },
      },
      { ...ctx.kept, browserID: 'browser-2', sessionID: 'desk' },
      { browserID: 'browser-3', sessionID: 'shed', registration: null },
    ],
    ctx.asked,
  );

  expect(change).toStrictEqual({
    kind: 'new',
    replaces: ['browser-1', 'browser-2'],
    isFirst: false,
  });
});
