import { expect, test } from 'bun:test';
import { resolveSessionKinds } from './resolve-session-kinds.ts';

test('it lets a code sign in every kind but one that a fixed token names', () => {
  const kinds = resolveSessionKinds({
    sessionKinds: [
      { name: 'app', actor: { id: 'owner', label: 'Owner' } },
      { name: 'reader', actor: { id: 'reader', label: 'Reader' } },
      { name: 'screen', actor: { id: 'screen', label: 'Screen' } },
    ],
    fixedTokens: [{ sessionKind: 'reader', digest: 'a'.repeat(64) }],
  });

  expect({
    byCode: kinds.byCode,
    known: kinds.findKind('screen')?.name,
    unknown: kinds.findKind('kiosk'),
    fixed: kinds.findFixedKind('a'.repeat(64)),
    otherDigest: kinds.findFixedKind('b'.repeat(64)),
  }).toStrictEqual({
    byCode: ['app', 'screen'],
    known: 'screen',
    unknown: null,
    fixed: 'reader',
    otherDigest: null,
  });
});

test('it refuses two kinds with one name', () => {
  expect(() =>
    resolveSessionKinds({
      sessionKinds: [
        { name: 'app', actor: { id: 'owner', label: 'Owner' } },
        { name: 'app', actor: { id: 'screen', label: 'Screen' } },
      ],
    }),
  ).toThrow('two kinds of session share a name');
});

test('it refuses a feed for a kind after the first', () => {
  expect(() =>
    resolveSessionKinds({
      sessionKinds: [
        { name: 'app', actor: { id: 'owner', label: 'Owner' }, hasFeed: true },
        { name: 'screen', actor: { id: 'screen', label: 'Screen' }, hasFeed: true },
      ],
    }),
  ).toThrow('only the first kind of session has a feed');
});

test.each([
  ['the first kind', 'app'],
  ['a kind that is not declared', 'kiosk'],
])('it refuses a fixed token of %s', (_which, sessionKind) => {
  expect(() =>
    resolveSessionKinds({
      sessionKinds: [
        { name: 'app', actor: { id: 'owner', label: 'Owner' } },
        { name: 'reader', actor: { id: 'reader', label: 'Reader' } },
      ],
      fixedTokens: [{ sessionKind, digest: 'a'.repeat(64) }],
    }),
  ).toThrow(`a fixed token names the kind ${sessionKind}, which is not one after the first`);
});

test('it refuses a fixed token whose digest is no SHA-256 in hex', () => {
  expect(() =>
    resolveSessionKinds({
      sessionKinds: [
        { name: 'app', actor: { id: 'owner', label: 'Owner' } },
        { name: 'reader', actor: { id: 'reader', label: 'Reader' } },
      ],
      fixedTokens: [{ sessionKind: 'reader', digest: 'dashboard-token' }],
    }),
  ).toThrow('a fixed token needs its SHA-256 in lowercase hex');
});
