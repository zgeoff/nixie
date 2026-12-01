import { expect, test } from 'bun:test';
import { collectCheckedScopes } from './collect-checked-scopes';

test('it keeps a scope missing that the last check never saw, though the read passes', () => {
  const kept = collectCheckedScopes(
    { granted: ['gmail.modify', 'drive'], missing: [] },
    { granted: ['gmail.modify', 'drive.file'], missing: [] },
  );

  expect(kept).toStrictEqual({
    granted: ['gmail.modify'],
    missing: [{ scope: 'drive', reason: 'not_granted' }],
  });
});

test('it grants a scope that the last check found missing once its read passes', () => {
  const kept = collectCheckedScopes(
    { granted: ['gmail.modify', 'drive'], missing: [] },
    { granted: ['gmail.modify'], missing: [{ scope: 'drive', reason: 'api_disabled' }] },
  );

  expect(kept).toStrictEqual({ granted: ['gmail.modify', 'drive'], missing: [] });
});

test('it takes the report as it is for a connection with no earlier check', () => {
  const report = { granted: ['drive'], missing: [] };

  expect(collectCheckedScopes(report, { granted: [], missing: [] })).toStrictEqual(report);
});

test('it keeps a scope missing on the checks after the first, until a consent grants it', () => {
  const first = collectCheckedScopes(
    { granted: ['gmail.modify', 'drive'], missing: [] },
    { granted: ['gmail.modify', 'drive.file'], missing: [] },
  );

  const second = collectCheckedScopes({ granted: ['gmail.modify', 'drive'], missing: [] }, first);

  expect(second).toStrictEqual({
    granted: ['gmail.modify'],
    missing: [{ scope: 'drive', reason: 'not_granted' }],
  });
});
