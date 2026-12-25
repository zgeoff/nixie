import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { codeModule } from './code-module.ts';

test('it reads the list of files again when nixie sends you a file', () => {
  expect(collectWatchedOperations(codeModule.watches ?? [], 'code.file-sent')).toContain(
    'files.list',
  );
});
