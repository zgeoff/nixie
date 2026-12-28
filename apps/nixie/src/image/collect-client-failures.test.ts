import { expect, test } from 'bun:test';
import { collectClientFailures } from './collect-client-failures.ts';

test('it reports shared omissions once and distinguishes browser and device omissions', () => {
  const failures = collectClientFailures({
    url: 'http://localhost',
    pageFailures: [],
    browserOperations: ['devices.list', 'kernel.activity', 'tasks.list'],
    operations: ['rules.list', 'kernel.activity', 'tasks.list'],
  });

  expect(failures).toStrictEqual([
    'the signed-in browser did not list rules.list',
    'a signed-in device did not list devices.list',
    'neither the signed-in browser nor the device listed conversation.read',
  ]);
});
