import { expect, test } from 'bun:test';
import { requireNoticeModules } from './require-notice-modules.ts';

test('it names each notice that belongs to no module, and the modules there are', () => {
  expect(() => {
    requireNoticeModules([{ name: 'tasks' }, { name: 'backups' }], ['backup', 'tasks']);
  }).toThrowWithMessage(Error, /none of: backup\. The modules are tasks, backups$/u);
});

test('it takes the name of a module that has no notice', () => {
  expect(() => {
    requireNoticeModules([{ name: 'tasks' }, { name: 'backups' }], ['backups', 'tasks']);
  }).not.toThrow();
});
