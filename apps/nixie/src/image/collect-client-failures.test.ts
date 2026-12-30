import { expect, test } from 'bun:test';
import { collectClientFailures } from './collect-client-failures.ts';

test('it reports shared omissions once and distinguishes browser and device omissions', () => {
  const failures = collectClientFailures({
    pageFailures: [],
    browserOperations: [
      'devices.list',
      'kernel.activity',
      'conversation.list',
      'conversation.create-thread',
      'conversation.read-thread',
      'conversation.send',
    ],
    operations: [
      'rules.list',
      'kernel.activity',
      'conversation.list',
      'conversation.create-thread',
      'conversation.read-thread',
      'conversation.send',
    ],
  });

  expect(failures).toStrictEqual([
    'the signed-in browser did not list rules.list',
    'a signed-in device did not list devices.list',
    'neither the signed-in browser nor the device listed conversation.read',
  ]);
});

test('it names each operation that a thread needs when no client lists it', () => {
  const operations = [
    'devices.list',
    'rules.list',
    'kernel.activity',
    'conversation.list',
    'conversation.read',
  ];

  const failures = collectClientFailures({
    pageFailures: [],
    browserOperations: operations,
    operations,
  });

  expect(failures).toStrictEqual([
    'neither the signed-in browser nor the device listed conversation.create-thread, conversation.read-thread, conversation.send',
  ]);
});
