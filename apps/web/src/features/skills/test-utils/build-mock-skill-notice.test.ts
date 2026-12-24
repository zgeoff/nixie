import { expect, test } from 'bun:test';
import { buildMockSkillNotice } from './build-mock-skill-notice.ts';

test('it builds a new version that can still be undone, with the fields it is given', () => {
  expect(buildMockSkillNotice({ hasYours: true })).toStrictEqual({
    changeID: 'change-2',
    actionID: 'action-2',
    skillID: 'skill-kites',
    name: 'kites',
    atMs: 1_800_000_000_000,
    version: '9c1f02ab41d0e5b7',
    number: 2,
    isNew: false,
    hasYours: true,
    undo: 'available',
  });
});
