import { expect, test } from 'bun:test';
import { toRenamedCallCaps } from './to-renamed-call-caps';

test('it moves a cap keyed by an old tool name to the current name', () => {
  expect(toRenamedCallCaps({ 'tasks.list': 2, 'time.now': 5, search: 1 })).toStrictEqual({
    'task.list': 2,
    'time.now': 5,
    'web.search': 1,
  });
});

test('it keeps the cap under the current name when both names hold one', () => {
  expect(toRenamedCallCaps({ 'tasks.list': 2, 'task.list': 7 })).toStrictEqual({ 'task.list': 7 });
});

test('it leaves caps that name no old tool as they are', () => {
  expect(toRenamedCallCaps({ 'task.list': 3 })).toStrictEqual({ 'task.list': 3 });
});
