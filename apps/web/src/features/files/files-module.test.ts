import { expect, test } from 'bun:test';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { buildFileInfoKey } from './build-file-info-key.ts';
import { filesModule } from './files-module.ts';

test('it reads the facts of each file a message holds again when nixie erases an event', () => {
  const watched = collectWatchedOperations(filesModule.watches ?? [], 'events.erased');
  const [scope, operation] = buildFileInfoKey('fle_3k9a');

  expect(watched.map((name) => buildOperationKey(name))).toContainEqual([scope, operation]);
});
