import { expect, test } from 'bun:test';
import { PERMISSION_SCOPES } from '../constants.ts';
import { pickPermissions } from './pick-permissions.ts';

function setupTest() {
  const granted = {
    gmail: 'granted',
    calendar: 'granted',
    'calendar-list': 'granted',
    drive: 'granted',
  } as const;

  return { granted };
}

test('it takes what you granted before the first check', () => {
  const permissions = pickPermissions([PERMISSION_SCOPES.gmail, 'openid'], null);

  expect(permissions).toStrictEqual({
    gmail: 'granted',
    calendar: 'left-out',
    'calendar-list': 'left-out',
    drive: 'left-out',
  });
});

test('it keeps a permission out that you left out, though its read passes', () => {
  const ctx = setupTest();

  const permissions = pickPermissions(
    [PERMISSION_SCOPES.gmail, PERMISSION_SCOPES.calendar, PERMISSION_SCOPES['calendar-list']],
    ctx.granted,
  );

  expect(permissions).toStrictEqual({ ...ctx.granted, drive: 'left-out' });
});

test('it takes what the last check found of a permission that you granted', () => {
  const ctx = setupTest();

  const permissions = pickPermissions(Object.values(PERMISSION_SCOPES), {
    ...ctx.granted,
    drive: 'api-off',
  });

  expect(permissions).toStrictEqual({ ...ctx.granted, drive: 'api-off' });
});
