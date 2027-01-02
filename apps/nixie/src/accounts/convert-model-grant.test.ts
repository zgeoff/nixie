import { expect, test } from 'bun:test';
import { convertModelGrant } from './convert-model-grant.ts';

test('it keeps a listed agent from controlling another use of a shared account', () => {
  const listed = convertModelGrant([
    'models.disconnect',
    'models.connect',
    'images.connect',
    'calls.connect',
    'notebook.write',
  ]);

  expect(listed).toMatchObject({
    operations: ['calls.allow', 'notebook.write'],
    withheld: ['models.disconnect', 'models.connect', 'images.connect', 'calls.connect'],
  });
});

test('it keeps a thread restriction on both rotation and permission for an earlier connection', () => {
  const restricted = convertModelGrant(['calls.connect', 'recordings.disconnect', 'notebook.read']);

  expect(restricted.blocked.toSorted()).toStrictEqual([
    'calls.allow',
    'models.connect',
    'models.disconnect',
    'models.replace',
    'models.revoke',
    'notebook.read',
  ]);
});
